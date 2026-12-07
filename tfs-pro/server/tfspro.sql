-- TFS Pro on the TFS Supabase (api.thefilmyspace.tech): team projects, who has which open, review.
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
drop policy if exists tfspro_projects_read on public.tfspro_projects;
create policy tfspro_projects_read on public.tfspro_projects for select to authenticated using (public.tfspro_is_editor());
drop policy if exists tfspro_notes_read on public.tfspro_review_notes;
create policy tfspro_notes_read on public.tfspro_review_notes for select to authenticated using (public.tfspro_is_editor());
-- No write policies: every change goes through the functions below.
revoke all on public.tfspro_projects, public.tfspro_review_notes from anon, authenticated;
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
    status = case when status = 'approved' and data is distinct from (p_data - 'review') then 'draft' else status end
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

-- Projects list without the (big) project data, with names instead of ids.
create or replace function public.tfspro_list() returns table (
  id text, name text, status text, version integer, updated_at timestamptz, updated_by text,
  lock_by text, lock_mine boolean, lock_device text, lock_at timestamptz
) language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.status, p.version, p.updated_at, public.tfspro_name(p.updated_by),
    public.tfspro_name(p.lock_by), p.lock_by = public.current_member_id(), p.lock_device, p.lock_at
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

revoke all on function public.tfspro_is_editor(), public.tfspro_name(uuid), public.tfspro_me(),
  public.tfspro_save(text, text, jsonb, integer, boolean), public.tfspro_lock(text, text, boolean, boolean),
  public.tfspro_review(text, text, text), public.tfspro_list(), public.tfspro_notes(text) from public, anon;
-- The read policies call tfspro_is_editor(), so signed-in users may run it (it only says yes / no).
grant execute on function public.tfspro_is_editor() to authenticated;
grant execute on function public.tfspro_me(), public.tfspro_save(text, text, jsonb, integer, boolean),
  public.tfspro_lock(text, text, boolean, boolean), public.tfspro_review(text, text, text),
  public.tfspro_list(), public.tfspro_notes(text) to authenticated;

commit;

notify pgrst, 'reload schema';
