-- RajBuild OS 8609c30, source 0008_onboarding_and_notifications.sql
-- First-company onboarding, last-owner protection and operational notifications

create or replace function public.ensure_not_last_owner() returns trigger
language plpgsql security definer set search_path=public as $$
declare
  owner_count integer;
  old_owner boolean;
begin
  old_owner := public.role_is_owner(old.role_id);
  if tg_op='UPDATE' and not old_owner then return new; end if;
  if tg_op='UPDATE' and old_owner and new.status='active' and public.role_is_owner(new.role_id) then return new; end if;
  select count(*) into owner_count
  from memberships
  where company_id=old.company_id and status='active' and role_id in (select id from roles where company_id is null and key='owner');
  if owner_count <= 1 then raise exception 'the last active owner cannot be removed or suspended'; end if;
  return coalesce(new,old);
end $$;

drop trigger if exists prevent_last_owner_update on public.memberships;
create trigger prevent_last_owner_update before update or delete on public.memberships
  for each row execute function public.ensure_not_last_owner();

create or replace function public.create_first_company(p_name text,p_legal_name text default null,p_gstin text default null,p_state_code text default null,p_state_name text default null,p_city text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if exists(select 1 from memberships where user_id=auth.uid() and status='active') then raise exception 'a company membership already exists'; end if;
  insert into companies(name,legal_name,gstin,state_code,state_name,city)
  values(p_name,p_legal_name,p_gstin,p_state_code,p_state_name,p_city)
  returning id into cid;
  insert into memberships(company_id,user_id,role_id)
  select cid,auth.uid(),id from roles where company_id is null and key='owner';
  return cid;
end $$;

revoke all on function public.ensure_not_last_owner() from public;
revoke all on function public.create_first_company(text,text,text,text,text,text) from public;
grant execute on function public.create_first_company(text,text,text,text,text,text) to authenticated;

create or replace function public.notify_user(p_company_id uuid,p_user_id uuid,p_title text,p_body text,p_link text default null)
returns void language plpgsql security definer set search_path=public as $$
begin
  if p_company_id is null or p_user_id is null then return; end if;
  insert into notifications(company_id,user_id,title,body,link) values(p_company_id,p_user_id,p_title,p_body,p_link);
end $$;

revoke all on function public.notify_user(uuid,uuid,text,text,text) from public;

create or replace function public.notify_on_payment() returns trigger
language plpgsql security definer set search_path=public as $$
declare uid uuid;
begin
  if tg_op='INSERT' then
    for uid in select m.user_id from memberships m join role_permissions rp on rp.role_id=m.role_id
      where m.company_id=new.company_id and m.status='active'
      and rp.permission_key='payments.approve'
    loop
      perform notify_user(new.company_id,uid,'Payment request submitted','A new RA bill is awaiting approval','/payments');
    end loop;
  elsif new.status is distinct from old.status then
    perform notify_user(new.company_id,new.submitted_by_user_id,
      'Payment request updated','Your RA bill status changed to '||new.status,
      '/payments');
  end if;
  return new;
end $$;

create trigger notify_payment_status after insert or update on public.payment_requests
  for each row execute function public.notify_on_payment();

create or replace function public.notify_on_revision() returns trigger
language plpgsql security definer set search_path=public as $$
declare uid uuid;
begin
  if tg_op='INSERT' then
    for uid in select m.user_id from memberships m join role_permissions rp on rp.role_id=m.role_id
      where m.company_id=new.company_id and m.status='active'
      and rp.permission_key='budget.manage'
    loop
      perform notify_user(new.company_id,uid,'Budget revision proposed','A budget revision is awaiting approval','/budgets');
    end loop;
  elsif new.status is distinct from old.status then
    perform notify_user(new.company_id,new.submitted_by_user_id,
      'Budget revision updated','Your budget revision status changed to '||new.status,
      '/budgets');
  end if;
  return new;
end $$;

create trigger notify_revision_status after insert or update on public.budget_revisions
  for each row execute function public.notify_on_revision();

revoke execute on function public.ensure_not_last_owner(), public.notify_user(uuid,uuid,text,text,text),
  public.notify_on_payment(), public.notify_on_revision() from public, anon, authenticated;
revoke execute on function public.create_first_company(text,text,text,text,text,text) from anon;
