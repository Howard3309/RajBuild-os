create or replace function public.prevent_tenant_change()
returns trigger language plpgsql as $$
begin
  if new.company_id is distinct from old.company_id then
    raise exception 'company_id cannot be changed';
  end if;
  if tg_table_name in ('memberships', 'project_members') then
    if new.user_id is distinct from old.user_id then
      raise exception 'user_id cannot be changed';
    end if;
  end if;
  return new;
end $$;
