-- Current workflow records one bank transfer for one approved bill.
create unique index company_payment_reference on public.payment_requests
  (company_id,upper(trim(utr_reference))) where status='PAID';
alter table public.payment_requests add column transferred_paise bigint,
  add constraint reconciled_payment check (
    (status='PAID' and transferred_paise is not null and transferred_paise=net_payable_paise
      and utr_reference is not null and paid_by_user_id is not null and paid_at is not null)
    or (status<>'PAID' and transferred_paise is null)
  ) not valid;

drop function public.mark_payment_paid(uuid,text);
create function public.mark_payment_paid(p_payment_id uuid,p_utr text,p_amount_paise bigint)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare p public.payment_requests;
begin
  if p_utr is null or p_utr !~ '^[A-Za-z0-9-]{6,80}$' then raise exception 'invalid UTR'; end if;
  select * into p from public.payment_requests where id=p_payment_id for update;
  if not found or not public.has_permission(p.company_id,p.project_id,'payments.approve') then
    raise exception 'Payment unavailable';
  end if;
  if p.status<>'APPROVED' then raise exception 'Payment request is not approved'; end if;
  if p_amount_paise is distinct from p.net_payable_paise then raise exception 'Transfer amount differs from invoice net'; end if;
  update public.payment_requests set status='PAID',paid_by_user_id=auth.uid(),paid_at=now(),
    utr_reference=upper(p_utr),transferred_paise=p_amount_paise where id=p.id;
  insert into public.audit_logs(company_id,actor_id,action,table_name,record_id,new_data)
    values(p.company_id,auth.uid(),'PAID','payment_requests',p.id,
      jsonb_build_object('utr_reference',upper(p_utr),'transferred_paise',p_amount_paise));
end $$;
revoke execute on function public.mark_payment_paid(uuid,text,bigint) from public,anon;
grant execute on function public.mark_payment_paid(uuid,text,bigint) to authenticated;

-- Check open contractual commitments independently of billed value. There is
-- no bill-to-order allocation, so adding bills would double-count some costs.
drop trigger check_po_budget on public.purchase_orders;
drop function public.check_po_budget();
create function public.check_commitments() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare budget numeric; committed numeric;
begin
  perform 1 from public.projects where id=new.project_id for update;
  select coalesce(sum(revised_budget_paise),0) into budget from public.boq_cost_heads where project_id=new.project_id;
  select coalesce(sum(amount_paise),0) into committed from public.purchase_orders
    where project_id=new.project_id and status in ('ISSUED','ACKNOWLEDGED');
  select committed+coalesce(sum(contract_value_paise),0) into committed from public.work_orders
    where project_id=new.project_id and status in ('ISSUED','ACKNOWLEDGED','IN_PROGRESS');
  if committed>budget then raise exception 'Open commitments would exceed the project budget'; end if;
  return new;
end $$;
revoke execute on function public.check_commitments() from public,anon,authenticated;
create trigger check_po_budget after insert or update on public.purchase_orders
  for each row when (new.status in ('ISSUED','ACKNOWLEDGED')) execute function public.check_commitments();
create trigger check_wo_budget after insert or update on public.work_orders
  for each row when (new.status in ('ISSUED','ACKNOWLEDGED','IN_PROGRESS')) execute function public.check_commitments();
create trigger protect_committed_budget after update of revised_budget_paise on public.boq_cost_heads
  for each row when (new.revised_budget_paise<old.revised_budget_paise) execute function public.check_commitments();
create index work_order_exposure on public.work_orders(project_id,status);

create or replace function public.dashboard_finance(p_company uuid) returns jsonb
language sql stable security invoker set search_path = pg_catalog, public as $$
  with visible as materialized (
    select id, code, name, public.has_permission(company_id,id,'procurement.manage') as sees_orders,
      public.has_permission(company_id,id,'contractors.manage') as sees_work
    from public.projects
    where company_id = p_company
      and public.has_permission(company_id,id,'budget.view')
      and public.has_permission(company_id,id,'boq.view')
      and (public.has_permission(company_id,id,'expenses.create')
        or public.has_permission(company_id,id,'expenses.approve')
        or public.has_permission(company_id,id,'payments.approve'))
  ), budgets as (
    select project_id, sum(revised_budget_paise) as budget
    from public.boq_cost_heads where company_id=p_company group by project_id
  ), bills as (
    select project_id,
      sum(taxable_paise) filter (where status in ('APPROVED','PAID')) as billed,
      sum(net_payable_paise) filter (where status='APPROVED') as due,
      sum(net_payable_paise) filter (where status='PAID') as paid,
      sum(net_payable_paise) filter (where status='PENDING_APPROVAL') as pending
    from public.payment_requests where company_id=p_company group by project_id
  ), orders as (
    select project_id, sum(amount_paise) as ordered from public.purchase_orders
    where company_id=p_company and status in ('ISSUED','ACKNOWLEDGED') group by project_id
  ), work as (
    select project_id,sum(contract_value_paise) as contracted from public.work_orders
    where company_id=p_company and status in ('ISSUED','ACKNOWLEDGED','IN_PROGRESS') group by project_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',v.id,'code',v.code,'name',v.name,'budget',budget::text,
    'billed',coalesce(billed,0)::text,'due',coalesce(due,0)::text,
    'paid',coalesce(paid,0)::text,'pending',coalesce(pending,0)::text,
    'committed',case when sees_orders and sees_work then (coalesce(ordered,0)+coalesce(contracted,0))::text end,
    'orders',case when sees_orders then coalesce(ordered,0)::text end
  ) order by v.code,v.id),'[]'::jsonb)
  from visible v left join budgets b on b.project_id=v.id
  left join bills i on i.project_id=v.id left join orders o on o.project_id=v.id left join work w on w.project_id=v.id
$$;
revoke all on function public.dashboard_finance(uuid) from public, anon;
grant execute on function public.dashboard_finance(uuid) to authenticated;
