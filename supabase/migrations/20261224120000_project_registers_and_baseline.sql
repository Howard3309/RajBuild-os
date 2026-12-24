-- Install the read APIs before switching clients away from raw financial columns.
-- Only explicit, non-dynamic projections are exposed. Every row is checked against
-- the signed-in caller's membership and project permissions, including mixed roles.
create function public.project_register(p_company uuid)
returns table (
  id uuid, code text, name text, location text, status text, start_date date,
  target_end_date date, contract_value_paise bigint, progress_pct integer,
  rera_number text, state_code text, state_name text, project_type text
)
language sql stable security definer set search_path = pg_catalog as $$
  select p.id,p.code,p.name,p.location,p.status,p.start_date,p.target_end_date,
    case when public.has_permission(p.company_id,p.id,'budget.view') then p.contract_value_paise end,
    p.progress_pct,p.rera_number,p.state_code,p.state_name,p.project_type
  from public.projects p
  where p.company_id=p_company and public.has_permission(p.company_id,p.id,'projects.view')
$$;

create function public.boq_register(p_company uuid)
returns table (
  id uuid, project_id uuid, cost_code text, title text, original_budget_paise bigint,
  approved_amendments_paise bigint, revised_budget_paise bigint
)
language sql stable security definer set search_path = pg_catalog as $$
  with visible as materialized (
    select p.id,public.has_permission(p.company_id,p.id,'budget.view') as amounts
    from public.projects p where p.company_id=p_company
      and public.has_permission(p.company_id,p.id,'projects.view')
      and public.has_permission(p.company_id,p.id,'boq.view')
  )
  select h.id,h.project_id,h.cost_code,h.title,
    case when v.amounts then h.original_budget_paise end,
    case when v.amounts then h.approved_amendments_paise end,
    case when v.amounts then h.revised_budget_paise end
  from public.boq_cost_heads h join visible v on h.project_id=v.id
  where h.company_id=p_company
$$;

-- Preserve the metadata-only audit screen even for readers without financial access.
create function public.audit_register(p_company uuid)
returns table (id bigint, created_at timestamptz, actor_id uuid, action text, table_name text)
language sql stable security definer set search_path = pg_catalog as $$
  select a.id,a.created_at,a.actor_id,a.action,a.table_name
  from public.audit_logs a where a.company_id=p_company
    and public.has_permission(p_company,null,'audit.view')
  order by a.created_at desc,a.id desc limit 100
$$;
revoke all on function public.project_register(uuid),public.boq_register(uuid),public.audit_register(uuid)
  from public, anon, authenticated;
grant execute on function public.project_register(uuid),public.boq_register(uuid),public.audit_register(uuid)
  to authenticated;

-- A project row is already locked by the INSERT or UPDATE. Seed only an empty
-- BOQ. A contract edit must never overwrite quantities, revisions or custom heads.
create or replace function public.create_project_boq() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
declare
  budget bigint := coalesce(new.contract_value_paise,new.original_budget_paise);
  civil bigint;
  mep bigint;
begin
  if budget is null or budget <= 0 or exists (
    select 1 from public.boq_cost_heads h where h.project_id=new.id
  ) then return new; end if;

  -- Each head has a positive-paise constraint. Avoid rounding a tiny share to zero.
  if budget < 3 then
    insert into public.boq_cost_heads(company_id,project_id,cost_code,title,original_budget_paise,revised_budget_paise)
    values (new.company_id,new.id,'BOQ-01','General works',budget,budget);
  else
    civil := least(budget-2,round(budget * 0.55));
    mep := greatest(1,least(budget-civil-1,round(budget * 0.25)));
    insert into public.boq_cost_heads(company_id,project_id,cost_code,title,original_budget_paise,revised_budget_paise)
    values
      (new.company_id,new.id,'BOQ-01','Civil, Excavation & RCC Structure',civil,civil),
      (new.company_id,new.id,'BOQ-02','MEP, Elevators & Utilities',mep,mep),
      (new.company_id,new.id,'BOQ-03','Finishing, Approvals & Consultancy',budget-civil-mep,budget-civil-mep);
  end if;
  update public.projects set original_budget_paise=budget,revised_budget_paise=budget
    where id=new.id and company_id=new.company_id;
  return new;
end $$;

create trigger projects_price_boq after update of contract_value_paise on public.projects
  for each row when (new.contract_value_paise > 0) execute function public.create_project_boq();

-- Repair formerly unpriced projects already edited before this deployment.
-- Do not infer a baseline over an existing budget or approved amendment.
update public.projects p set contract_value_paise=p.contract_value_paise
where p.contract_value_paise>0 and coalesce(p.original_budget_paise,0)=0
  and coalesce(p.revised_budget_paise,0)=0
  and not exists (select 1 from public.boq_cost_heads h where h.project_id=p.id);

create index if not exists payment_register_order on public.payment_requests(company_id,submitted_at desc,id desc);
create index if not exists revision_register_order on public.budget_revisions(company_id,submitted_at desc,id desc);
create index if not exists head_register_order on public.boq_cost_heads(company_id,cost_code,id);
notify pgrst, 'reload schema';
