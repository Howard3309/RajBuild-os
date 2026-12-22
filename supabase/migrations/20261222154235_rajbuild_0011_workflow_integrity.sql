-- RajBuild OS 8609c30, source 0011_workflow_integrity.sql
-- Restrict workflow changes to database functions and serialize each decision.
revoke update, delete on public.payment_requests, public.budget_revisions from authenticated;
drop policy payments_update on public.payment_requests;
drop policy revisions_update on public.budget_revisions;

drop policy payments_insert on public.payment_requests;
create policy payments_insert on public.payment_requests for insert to authenticated with check (
  submitted_by_user_id=auth.uid()
  and (public.has_permission(company_id,project_id,'expenses.create') or public.has_permission(company_id,project_id,'payments.submit'))
  and status='PENDING_APPROVAL' and reviewed_by_user_id is null and reviewed_at is null and review_notes is null
  and paid_by_user_id is null and paid_at is null and utr_reference is null
);
drop policy revisions_insert on public.budget_revisions;
create policy revisions_insert on public.budget_revisions for insert to authenticated with check (
  submitted_by_user_id=auth.uid()
  and (public.has_permission(company_id,project_id,'budget.manage') or public.has_permission(company_id,project_id,'budget.propose'))
  and status='PENDING_APPROVAL' and reviewed_by_user_id is null and reviewed_at is null and review_notes is null
);
drop policy payments_select on public.payment_requests;
create policy payments_select on public.payment_requests for select to authenticated using (
  public.has_permission(company_id,project_id,'expenses.create')
  or (submitted_by_user_id=auth.uid() and public.has_permission(company_id,project_id,'payments.submit'))
  or public.has_permission(company_id,project_id,'expenses.approve') or public.has_permission(company_id,project_id,'payments.approve')
);

create or replace function public.decide_payment_request(p_payment_id uuid,p_decision text,p_review_notes text)
returns void language plpgsql security definer set search_path=public as $$
declare p payment_requests;
begin
  if p_decision is null or p_decision not in ('APPROVED','REJECTED') then raise exception 'invalid payment decision'; end if;
  if char_length(trim(coalesce(p_review_notes,''))) not between 4 and 500 then raise exception 'review notes required'; end if;
  select * into p from payment_requests where id=p_payment_id for update;
  if not found then raise exception 'payment request not found'; end if;
  if p.status <> 'PENDING_APPROVAL' then raise exception 'payment request is not pending'; end if;
  if p.submitted_by_user_id=auth.uid() then raise exception 'maker-checker violation'; end if;
  if not has_permission(p.company_id,p.project_id,'payments.approve')
     and not has_permission(p.company_id,p.project_id,'expenses.approve') then
    raise exception 'not authorised to decide payment';
  end if;
  update payment_requests set status=p_decision,reviewed_by_user_id=auth.uid(),reviewed_at=now(),review_notes=p_review_notes
  where id=p_payment_id;
  insert into audit_logs(company_id,actor_id,action,table_name,record_id,new_data)
  values(p.company_id,auth.uid(),p_decision,'payment_requests',p_payment_id, jsonb_build_object('review_notes',p_review_notes));
end $$;

create or replace function public.mark_payment_paid(p_payment_id uuid,p_utr text)
returns void language plpgsql security definer set search_path=public as $$
declare p payment_requests;
begin
  if p_utr is null or p_utr !~ '^[A-Za-z0-9-]{6,80}$' then raise exception 'invalid UTR'; end if;
  select * into p from payment_requests where id=p_payment_id for update;
  if not found then raise exception 'payment request not found'; end if;
  if p.status <> 'APPROVED' then raise exception 'payment request is not approved'; end if;
  if not has_permission(p.company_id,p.project_id,'payments.approve') then raise exception 'not authorised to record payment'; end if;
  update payment_requests set status='PAID',paid_by_user_id=auth.uid(),paid_at=now(),utr_reference=upper(p_utr)
  where id=p_payment_id;
  insert into audit_logs(company_id,actor_id,action,table_name,record_id,new_data)
  values(p.company_id,auth.uid(),'PAID','payment_requests',p_payment_id,jsonb_build_object('utr_reference',upper(p_utr)));
end $$;

create or replace function public.decide_budget_revision(p_revision_id uuid,p_decision text,p_review_notes text)
returns void language plpgsql security definer set search_path=public as $$
declare r budget_revisions; h boq_cost_heads;
begin
  if p_decision is null or p_decision not in ('APPROVED','REJECTED') then raise exception 'invalid budget decision'; end if;
  if char_length(trim(coalesce(p_review_notes,''))) not between 4 and 500 then raise exception 'review notes required'; end if;
  select * into r from budget_revisions where id=p_revision_id for update;
  if not found then raise exception 'budget revision not found'; end if;
  if r.status <> 'PENDING_APPROVAL' then raise exception 'budget revision is not pending'; end if;
  if r.submitted_by_user_id=auth.uid() then raise exception 'maker-checker violation'; end if;
  if not has_permission(r.company_id,r.project_id,'budget.manage') then raise exception 'not authorised to decide budget revision'; end if;

  update budget_revisions set status=p_decision,reviewed_by_user_id=auth.uid(),reviewed_at=now(),review_notes=p_review_notes
  where id=p_revision_id;

  if p_decision='APPROVED' then
    perform 1 from projects where id=r.project_id for update;
    select * into h from boq_cost_heads where id=r.cost_head_id for update;
    if h.revised_budget_paise+r.delta_paise <= 0 then raise exception 'revision would reduce cost head below zero'; end if;
    update boq_cost_heads set approved_amendments_paise=approved_amendments_paise+r.delta_paise,
      revised_budget_paise=revised_budget_paise+r.delta_paise where id=r.cost_head_id;
    update projects set revised_budget_paise=coalesce(revised_budget_paise, (
      select sum(revised_budget_paise)-r.delta_paise from boq_cost_heads where project_id=r.project_id
    ))+r.delta_paise where id=r.project_id;
  end if;

  insert into audit_logs(company_id,actor_id,action,table_name,record_id,new_data)
  values(r.company_id,auth.uid(),p_decision,'budget_revisions',p_revision_id,jsonb_build_object('review_notes',p_review_notes));
end $$;

-- Allocate new identifiers in the database and preserve existing unique references.
create sequence public.budget_revision_reference_seq;
select setval('public.budget_revision_reference_seq', greatest(1, coalesce((
  select max((substring(revision_number from '[0-9]{1,15}$'))::bigint)
  from public.budget_revisions
), 0) + 1), false);

with numbered as (
  select id, row_number() over (partition by company_id, project_id, revision_number order by submitted_at, id) as duplicate
  from public.budget_revisions
)
update public.budget_revisions r
set revision_number='BCR-' || upper(left(r.project_id::text,8)) || '-' || nextval('public.budget_revision_reference_seq')
from numbered n where n.id=r.id and n.duplicate > 1;

alter table public.budget_revisions
  add constraint budget_revision_project_reference unique(company_id,project_id,revision_number);

create function public.assign_budget_revision_reference() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  new.revision_number := 'BCR-' || upper(left(new.project_id::text,8)) || '-' || nextval('public.budget_revision_reference_seq');
  return new;
end $$;

revoke all on function public.assign_budget_revision_reference() from public, anon, authenticated;
create trigger assign_budget_revision_reference before insert on public.budget_revisions
  for each row execute function public.assign_budget_revision_reference();

create or replace function public.ensure_not_last_owner() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.status <> 'active' or not public.role_is_owner(old.role_id) then
    return coalesce(new,old);
  end if;
  if tg_op='UPDATE' and new.status='active' and public.role_is_owner(new.role_id) then
    return new;
  end if;
  perform 1 from public.companies where id=old.company_id for update;
  if found and not exists (
    select 1 from public.memberships
    where company_id=old.company_id and user_id<>old.user_id and status='active' and public.role_is_owner(role_id)
  ) then
    raise exception 'the last active owner cannot be removed or suspended';
  end if;
  return coalesce(new,old);
end $$;

revoke all privileges on sequence public.budget_revision_reference_seq from public, anon, authenticated;
