-- Admin can delete a student completely, bills too. Bills stay undeletable
-- everywhere else; only this function may remove them (and the app logs what
-- was removed). Safe to run again.

create or replace function public.forbid_delete()
returns trigger
language plpgsql
as $$
begin
  if current_setting('app.delete_student', true) = 'on' then
    return old;
  end if;
  raise exception '% rows are never deleted', tg_table_name;
end $$;

create or replace function public.delete_student_completely(p_student uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  perform set_config('app.delete_student', 'on', true);
  delete from public.invoices where student_id = p_student;
  get diagnostics n = row_count;
  delete from public.students where id = p_student;
  perform set_config('app.delete_student', 'off', true);
  return n;
end $$;

revoke execute on function public.delete_student_completely(uuid) from public, anon, authenticated;
grant execute on function public.delete_student_completely(uuid) to service_role;
notify pgrst, 'reload schema';
