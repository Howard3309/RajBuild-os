-- One statement snapshot. Aggregate each ledger before joining, so multiple
-- heads, orders and bills cannot multiply each other's amounts.
create index if not exists dashboard_bills on public.payment_requests(company_id,project_id,status);
create index if not exists dashboard_orders on public.purchase_orders(company_id,project_id,status);

create function public.dashboard_finance(p_company uuid) returns jsonb
language sql stable security invoker set search_path = pg_catalog, public as $$
  with visible as materialized (
    select id, code, name, public.has_permission(company_id,id,'procurement.manage') as sees_orders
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
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',v.id,'code',v.code,'name',v.name,'budget',budget::text,
    'billed',coalesce(billed,0)::text,'due',coalesce(due,0)::text,
    'paid',coalesce(paid,0)::text,'pending',coalesce(pending,0)::text,
    'orders',case when sees_orders then coalesce(ordered,0)::text end
  ) order by v.code,v.id),'[]'::jsonb)
  from visible v left join budgets b on b.project_id=v.id
  left join bills i on i.project_id=v.id left join orders o on o.project_id=v.id
$$;
revoke all on function public.dashboard_finance(uuid) from public, anon;
grant execute on function public.dashboard_finance(uuid) to authenticated;
