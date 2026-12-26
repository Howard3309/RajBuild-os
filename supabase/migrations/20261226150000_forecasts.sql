-- An approved cost plan belongs to one immutable schedule version.
create function public.can_forecast(cid uuid, pid uuid) returns boolean
language sql stable security invoker set search_path=pg_catalog,public as $$
 select public.has_permission(cid,pid,'projects.view') and public.has_permission(cid,pid,'budget.view')
 and public.has_permission(cid,pid,'boq.view') and (
 public.has_permission(cid,pid,'payments.approve') or public.has_permission(cid,pid,'expenses.create')
 or public.has_permission(cid,pid,'expenses.approve'))
$$;

create table public.forecast_plans(
 company_id uuid not null, project_id uuid not null, version integer not null,
 locked_by uuid not null references public.profiles(id), locked_at timestamptz not null default now(),
 heads jsonb not null, primary key(project_id,version),
 foreign key(project_id,company_id) references public.projects(id,company_id) on delete cascade
);
alter table public.forecast_plans enable row level security;
revoke all on public.forecast_plans from public,anon,authenticated;
grant select on public.forecast_plans to authenticated;
create policy plan_read on public.forecast_plans for select to authenticated
 using (public.can_forecast(company_id,project_id));

create function public.lock_forecast(cid uuid,pid uuid,revision integer) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
declare allocation jsonb;
begin
 if not (public.can_forecast(cid,pid) and public.has_permission(cid,pid,'budget.manage'))
 or not exists(select from public.schedule_baselines where company_id=cid and project_id=pid and version=revision)
 then raise exception 'Schedule or budget unavailable'; end if;
 select jsonb_agg(jsonb_build_object('id',h.id,'amount',h.revised_budget_paise::text,'tasks',
   coalesce((select jsonb_agg(s.task_id order by s.task_id) from public.activity_scopes s
    where s.head_id=h.id and s.project_id=pid and s.company_id=cid),'[]'::jsonb)) order by h.id)
 into allocation from public.boq_cost_heads h where h.company_id=cid and h.project_id=pid;
 if allocation is null then raise exception 'Set the BOQ first'; end if;
 insert into public.forecast_plans(company_id,project_id,version,locked_by,heads) values(cid,pid,revision,auth.uid(),allocation);
end $$;

-- Costs use the dashboard tax basis. Payables are net cash, never added to AC.
create function public.forecast_costs(cid uuid,pid uuid) returns jsonb
language sql stable security invoker set search_path=pg_catalog,public as $$
 with entries as (
   select coalesce(invoice_date,(submitted_at at time zone 'Asia/Kolkata')::date) d,
    taxable_paise cost,case when status='APPROVED' then net_payable_paise else 0 end due,
    case when status='PAID' then net_payable_paise else 0 end paid
    from public.payment_requests where company_id=cid and project_id=pid and status in ('APPROVED','PAID')
   union all
   select period_end,gross_paise,case when status='APPROVED' then net_paise else 0 end,
    case when status='PAID' then net_paise else 0 end
    from public.wage_entries where company_id=cid and project_id=pid and status in ('APPROVED','PAID')
 ), totals as (select d,sum(cost)::text cost,sum(due)::text due,sum(paid)::text paid from entries group by d)
 select coalesce(jsonb_agg(to_jsonb(t) order by d),'[]'::jsonb) from totals t where public.can_forecast(cid,pid)
$$;

-- Attach each whole receipt or bill once. Linking does not change stock or approve payments.
create table public.order_evidence(
 id uuid primary key default gen_random_uuid(), company_id uuid not null,project_id uuid not null,
 order_id uuid not null references public.purchase_orders(id) on delete cascade,
 line_id uuid references public.purchase_request_items(id),
 receipt_id uuid unique references public.stock_movements(id),
 bill_id uuid unique references public.payment_requests(id),
 linked_by uuid not null default auth.uid() references public.profiles(id),linked_at timestamptz not null default now(),
 foreign key(project_id,company_id) references public.projects(id,company_id) on delete cascade,
 check((receipt_id is not null and line_id is not null and bill_id is null) or
 (receipt_id is null and line_id is null and bill_id is not null))
);
create index order_lookup on public.order_evidence(project_id,order_id);
alter table public.order_evidence enable row level security;
revoke all on public.order_evidence from public,anon,authenticated;
grant select,delete on public.order_evidence to authenticated;
grant insert(company_id,project_id,order_id,line_id,receipt_id,bill_id) on public.order_evidence to authenticated;
create policy evidence_access on public.order_evidence for all to authenticated using (
 public.can_forecast(company_id,project_id) and public.has_permission(company_id,project_id,'inventory.manage')
 and public.has_permission(company_id,project_id,'procurement.manage')
);
create function public.validate_evidence() returns trigger
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare po public.purchase_orders;
begin
 select * into po from public.purchase_orders where id=new.order_id and company_id=new.company_id
 and project_id=new.project_id and status in ('ISSUED','ACKNOWLEDGED','CLOSED');
 if not found then raise exception 'Order unavailable';end if;
 if new.bill_id is not null then
  if not exists(select from public.payment_requests where id=new.bill_id and vendor_id=po.vendor_id and
   company_id=po.company_id and project_id=po.project_id and status<>'REJECTED')
   then raise exception 'Invoice must be from the same project and vendor'; end if;
 elsif not exists(select from public.stock_movements m join public.inventory_items i on i.id=m.item_id
   join public.purchase_request_items r on r.id=new.line_id and r.company_id=po.company_id and r.request_id=po.request_id
   where m.id=new.receipt_id and m.project_id=po.project_id and m.company_id=po.company_id and m.movement_type='RECEIPT'
    and m.quantity>0 and lower(trim(i.unit))=lower(trim(r.unit))) then raise exception 'Receipt or unit mismatch';
 end if;
 return new;
end $$;
create trigger check_order_evidence before insert on public.order_evidence for each row execute function public.validate_evidence();
create trigger audit_order_evidence after insert or delete on public.order_evidence for each row execute function public.audit_row();
revoke all on function public.validate_evidence(),public.lock_forecast(uuid,uuid,integer),public.forecast_costs(uuid,uuid),public.can_forecast(uuid,uuid) from public,anon,authenticated;
grant execute on function public.lock_forecast(uuid,uuid,integer),public.forecast_costs(uuid,uuid),public.can_forecast(uuid,uuid) to authenticated;
