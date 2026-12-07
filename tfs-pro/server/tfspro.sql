-- TFS Pro on the TFS Supabase (api.thefilmyspace.tech): team projects, who has which open, review,
-- and live co-editing (changes as numbered operations).
-- Uses the tfs-app's own accounts: members (is_admin, active, is_client) and its checks
-- current_member_id(), is_active_member(), is_admin(). Only new tfspro_* objects are made; nothing
-- of the tfs-app is changed. Safe to run again (an update re-runs it).
--
-- Rules, checked here on the server (not in the editor's app):
--   * only active team members (not clients, not bots) see or save TFS Pro projects;
--   * a project open on another computer (lock fresher than 5 min) can't be saved over unless that
--     editor chooses "edit anyway";
--   * a save that started from an older version is refused (no silent overwrite);
--   * editors send for review; only an admin approves or asks for changes;
--   * changing an approved cut puts it back to draft.

begin;

create table if not exists public.tfspro_projects (
  id text primary key check (length(id) between 1 and 100),
  name text not null default 'Untitled project',
  data jsonb not null,
  status text not null default 'draft' check (status in ('draft', 'review', 'changes', 'approved')),
  version integer not null default 1,
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references public.members(id) on delete set null,
  updated_at timestamptz not null default now(),
  lock_by uuid references public.members(id) on delete set null,
  lock_device text,
  lock_at timestamptz
);

-- Live co-editing (step 2): every change is a small operation with a number per project.
alter table public.tfspro_projects add column if not exists op_seq bigint not null default 0;
alter table public.tfspro_projects add column if not exists snapshot_seq bigint not null default 0;

create table if not exists public.tfspro_ops (
  project_id text not null references public.tfspro_projects(id) on delete cascade,
  seq bigint not null,
  by_member uuid references public.members(id) on delete set null,
  device text not null,
  at timestamptz not null default now(),
  ops jsonb not null,
  primary key (project_id, seq)
);

-- Who is in a project right now (refreshed every few seconds while it is open).
create table if not exists public.tfspro_presence (
  project_id text not null references public.tfspro_projects(id) on delete cascade,
  member uuid not null references public.members(id) on delete cascade,
  device text not null,
  at timestamptz not null default now(),
  primary key (project_id, member, device)
);

create table if not exists public.tfspro_review_notes (
  id bigint generated always as identity primary key,
  project_id text not null references public.tfspro_projects(id) on delete cascade,
  by_member uuid references public.members(id) on delete set null,
  at timestamptz not null default now(),
  status text not null check (status in ('draft', 'review', 'changes', 'approved')),
  text text not null default ''
);
create index if not exists tfspro_review_notes_project on public.tfspro_review_notes (project_id, at);

-- A team member who may use TFS Pro: active, not a client, not a bot.
create or replace function public.tfspro_is_editor() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.is_active_member(), false) and exists (
    select 1 from public.members m
    where m.id = public.current_member_id() and not coalesce(m.is_client, false) and not coalesce(m.is_bot, false)
  );
$$;

create or replace function public.tfspro_name(m uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(display_name, ''), nullif(full_name, ''), email, 'Koi') from public.members where id = m;
$$;

alter table public.tfspro_projects enable row level security;
alter table public.tfspro_review_notes enable row level security;
alter table public.tfspro_ops enable row level security;
alter table public.tfspro_presence enable row level security;
drop policy if exists tfspro_projects_read on public.tfspro_projects;
create policy tfspro_projects_read on public.tfspro_projects for select to authenticated using (public.tfspro_is_editor());
drop policy if exists tfspro_notes_read on public.tfspro_review_notes;
create policy tfspro_notes_read on public.tfspro_review_notes for select to authenticated using (public.tfspro_is_editor());
-- No write policies: every change goes through the functions below.
revoke all on public.tfspro_projects, public.tfspro_review_notes, public.tfspro_ops, public.tfspro_presence from anon, authenticated;
grant select on public.tfspro_projects, public.tfspro_review_notes to authenticated;

-- Who I am in TFS Pro.
create or replace function public.tfspro_me() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m public.members;
begin
  select * into m from public.members where id = public.current_member_id();
  if m.id is null then return jsonb_build_object('member', false); end if;
  return jsonb_build_object('member', true, 'id', m.id, 'name', public.tfspro_name(m.id), 'admin', coalesce(m.is_admin, false), 'editor', public.tfspro_is_editor());
end $$;

-- Save a project. base = the version this save started from (0 for a new project).
-- force = save even though someone else has it open (they were asked and chose "edit anyway").
create or replace function public.tfspro_save(p_id text, p_name text, p_data jsonb, p_base integer, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.current_member_id();
  p public.tfspro_projects;
  was text;
begin
  if not public.tfspro_is_editor() then raise exception 'TFS Pro: sirf team ke active members' using errcode = '42501'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'TFS Pro: project data galat hai'; end if;
  if octet_length(p_data::text) > 20 * 1024 * 1024 then raise exception 'TFS Pro: project bahut bada hai (20 MB se zyada)'; end if;
  select * into p from public.tfspro_projects where id = p_id for update;
  if p.id is null then
    insert into public.tfspro_projects (id, name, data, created_by, updated_by, lock_by, lock_at)
    values (p_id, coalesce(nullif(trim(p_name), ''), 'Untitled project'), p_data - 'review', me, me, me, now())
    returning * into p;
    return jsonb_build_object('ok', true, 'version', p.version, 'status', p.status);
  end if;
  if not p_force and p.lock_by is not null and p.lock_by <> me and p.lock_at > now() - interval '5 minutes' then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'by', public.tfspro_name(p.lock_by), 'version', p.version);
  end if;
  was := p.status;
  if p_base <> p.version then
    return jsonb_build_object('ok', false, 'reason', 'conflict', 'by', public.tfspro_name(p.updated_by), 'version', p.version);
  end if;
  update public.tfspro_projects set
    name = coalesce(nullif(trim(p_name), ''), name),
    data = p_data - 'review',
    version = version + 1,
    updated_by = me,
    updated_at = now(),
    status = case when status = 'approved' and data is distinct from (p_data - 'review') then 'draft' else status end,
    snapshot_seq = op_seq
  where id = p_id returning * into p;
  if was = 'approved' and p.status = 'draft' then
    insert into public.tfspro_review_notes (project_id, by_member, status, text) values (p_id, me, 'draft', 'Approve ke baad badla gaya');
  end if;
  return jsonb_build_object('ok', true, 'version', p.version, 'status', p.status);
end $$;

-- "I have this open" (on = true, refreshed every minute) or "I closed it" (on = false).
-- Without force, a fresh lock of someone else is not taken: the answer says who has it.
create or replace function public.tfspro_lock(p_id text, p_device text, p_on boolean, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.current_member_id();
  p public.tfspro_projects;
begin
  if not public.tfspro_is_editor() then raise exception 'TFS Pro: sirf team ke active members' using errcode = '42501'; end if;
  select * into p from public.tfspro_projects where id = p_id for update;
  if p.id is null then return jsonb_build_object('ok', false, 'reason', 'missing'); end if;
  if not p_on then
    if p.lock_by = me and p.lock_device is not distinct from p_device then
      update public.tfspro_projects set lock_by = null, lock_device = null, lock_at = null where id = p_id;
    end if;
    return jsonb_build_object('ok', true);
  end if;
  if not p_force and p.lock_by is not null and p.lock_at > now() - interval '5 minutes'
     and (p.lock_by <> me or p.lock_device is distinct from p_device) then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'by', public.tfspro_name(p.lock_by), 'at', p.lock_at);
  end if;
  update public.tfspro_projects set lock_by = me, lock_device = p_device, lock_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- Move the review: editors draft/changes -> review and review -> draft; admins anything.
create or replace function public.tfspro_review(p_id text, p_to text, p_text text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.current_member_id();
  admin boolean := coalesce(public.is_admin(), false);
  p public.tfspro_projects;
begin
  if not public.tfspro_is_editor() then raise exception 'TFS Pro: sirf team ke active members' using errcode = '42501'; end if;
  select * into p from public.tfspro_projects where id = p_id for update;
  if p.id is null then raise exception 'TFS Pro: project server pe nahi hai'; end if;
  if p_to not in ('draft', 'review', 'changes', 'approved') or p_to = p.status then raise exception 'TFS Pro: ye status nahi ho sakta'; end if;
  if not admin and not ((p.status in ('draft', 'changes') and p_to = 'review') or (p.status = 'review' and p_to = 'draft')) then
    raise exception 'TFS Pro: ye sirf admin kar sakta hai' using errcode = '42501';
  end if;
  if p_to = 'changes' and coalesce(trim(p_text), '') = '' then raise exception 'TFS Pro: kya badalna hai, likho'; end if;
  update public.tfspro_projects set status = p_to where id = p_id;
  insert into public.tfspro_review_notes (project_id, by_member, status, text) values (p_id, me, p_to, coalesce(trim(p_text), ''));
  return jsonb_build_object('ok', true, 'status', p_to);
end $$;

-- Projects list without the (big) project data, with names instead of ids, and who is in it now.
drop function if exists public.tfspro_list();
create function public.tfspro_list() returns table (
  id text, name text, status text, version integer, updated_at timestamptz, updated_by text,
  lock_by text, lock_mine boolean, lock_device text, lock_at timestamptz, people text[]
) language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.status, p.version, p.updated_at, public.tfspro_name(p.updated_by),
    public.tfspro_name(p.lock_by), p.lock_by = public.current_member_id(), p.lock_device, p.lock_at,
    array(select distinct public.tfspro_name(x.member) from public.tfspro_presence x
          where x.project_id = p.id and x.at > now() - interval '30 seconds')
  from public.tfspro_projects p
  where public.tfspro_is_editor()
  order by p.updated_at desc;
$$;

create or replace function public.tfspro_notes(p_id text) returns table (by_name text, at timestamptz, status text, text text)
language sql stable security definer set search_path = public as $$
  select public.tfspro_name(n.by_member), n.at, n.status, n.text
  from public.tfspro_review_notes n
  where public.tfspro_is_editor() and n.project_id = p_id
  order by n.at, n.id;
$$;

-- Send my changes (a JSON list of operations). Returns their number.
create or replace function public.tfspro_push(p_id text, p_device text, p_ops jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.current_member_id();
  p public.tfspro_projects;
begin
  if not public.tfspro_is_editor() then raise exception 'TFS Pro: sirf team ke active members' using errcode = '42501'; end if;
  if p_ops is null or jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) = 0 then raise exception 'TFS Pro: badlaav khaali hain'; end if;
  if octet_length(p_ops::text) > 5 * 1024 * 1024 then raise exception 'TFS Pro: ek baar mein bahut bada badlaav (5 MB se zyada)'; end if;
  update public.tfspro_projects set op_seq = op_seq + 1, updated_by = me, updated_at = now(),
    status = case when status = 'approved' then 'draft' else status end
  where id = p_id returning * into p;
  if p.id is null then raise exception 'TFS Pro: project server pe nahi hai'; end if;
  insert into public.tfspro_ops (project_id, seq, by_member, device, ops) values (p_id, p.op_seq, me, coalesce(p_device, ''), p_ops);
  if p.status = 'draft' and (select n.status from public.tfspro_review_notes n where n.project_id = p_id order by n.at desc, n.id desc limit 1) = 'approved' then
    insert into public.tfspro_review_notes (project_id, by_member, status, text) values (p_id, me, 'draft', 'Approve ke baad badla gaya');
  end if;
  insert into public.tfspro_presence (project_id, member, device, at) values (p_id, me, coalesce(p_device, ''), now())
    on conflict (project_id, member, device) do update set at = now();
  return jsonb_build_object('ok', true, 'seq', p.op_seq, 'status', p.status);
end $$;

-- Everyone's changes after number p_after (oldest first), who else is in the project, its status.
-- Also says "I am here".
create or replace function public.tfspro_pull(p_id text, p_device text, p_after bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.current_member_id();
  p public.tfspro_projects;
  ops jsonb;
  people jsonb;
begin
  if not public.tfspro_is_editor() then raise exception 'TFS Pro: sirf team ke active members' using errcode = '42501'; end if;
  select * into p from public.tfspro_projects where id = p_id;
  if p.id is null then raise exception 'TFS Pro: project server pe nahi hai'; end if;
  insert into public.tfspro_presence (project_id, member, device, at) values (p_id, me, coalesce(p_device, ''), now())
    on conflict (project_id, member, device) do update set at = now();
  select coalesce(jsonb_agg(jsonb_build_object('seq', o.seq, 'device', o.device, 'by', public.tfspro_name(o.by_member), 'ops', o.ops) order by o.seq), '[]'::jsonb)
    into ops
  from (select * from public.tfspro_ops where project_id = p_id and seq > p_after order by seq limit 200) o;
  select coalesce(jsonb_agg(distinct public.tfspro_name(x.member)), '[]'::jsonb) into people
  from public.tfspro_presence x
  where x.project_id = p_id and x.at > now() - interval '20 seconds' and not (x.member = me and x.device = coalesce(p_device, ''));
  return jsonb_build_object('ops', ops, 'op_seq', p.op_seq, 'snapshot_seq', p.snapshot_seq, 'status', p.status, 'people', people);
end $$;

-- Store the whole project as it is after operation p_seq (any editor with nothing unsent may do it),
-- so opening it later doesn't need every operation since the start.
create or replace function public.tfspro_snapshot(p_id text, p_data jsonb, p_seq bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.tfspro_projects;
begin
  if not public.tfspro_is_editor() then raise exception 'TFS Pro: sirf team ke active members' using errcode = '42501'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'TFS Pro: project data galat hai'; end if;
  if octet_length(p_data::text) > 20 * 1024 * 1024 then raise exception 'TFS Pro: project bahut bada hai (20 MB se zyada)'; end if;
  select * into p from public.tfspro_projects where id = p_id for update;
  if p.id is null or p_seq <= p.snapshot_seq or p_seq > p.op_seq then return jsonb_build_object('ok', false); end if;
  update public.tfspro_projects set data = p_data - 'review', snapshot_seq = p_seq, version = version + 1,
    name = coalesce(nullif(trim(p_data ->> 'name'), ''), name)
  where id = p_id;
  -- Old operations are kept a day (an editor who was offline can still catch up), then dropped.
  delete from public.tfspro_ops where project_id = p_id and seq <= p_seq and at < now() - interval '1 day';
  return jsonb_build_object('ok', true);
end $$;

-- "I closed it".
create or replace function public.tfspro_leave(p_id text, p_device text)
returns void language sql security definer set search_path = public as $$
  delete from public.tfspro_presence where project_id = p_id and member = public.current_member_id() and device = coalesce(p_device, '');
$$;

revoke all on function public.tfspro_is_editor(), public.tfspro_name(uuid), public.tfspro_me(),
  public.tfspro_save(text, text, jsonb, integer, boolean), public.tfspro_lock(text, text, boolean, boolean),
  public.tfspro_review(text, text, text), public.tfspro_list(), public.tfspro_notes(text),
  public.tfspro_push(text, text, jsonb), public.tfspro_pull(text, text, bigint), public.tfspro_snapshot(text, jsonb, bigint),
  public.tfspro_leave(text, text) from public, anon;
-- The read policies call tfspro_is_editor(), so signed-in users may run it (it only says yes / no).
grant execute on function public.tfspro_is_editor() to authenticated;
grant execute on function public.tfspro_me(), public.tfspro_save(text, text, jsonb, integer, boolean),
  public.tfspro_lock(text, text, boolean, boolean), public.tfspro_review(text, text, text),
  public.tfspro_list(), public.tfspro_notes(text), public.tfspro_push(text, text, jsonb), public.tfspro_pull(text, text, bigint),
  public.tfspro_snapshot(text, jsonb, bigint), public.tfspro_leave(text, text) to authenticated;

commit;

notify pgrst, 'reload schema';
