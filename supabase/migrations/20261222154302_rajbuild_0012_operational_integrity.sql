-- RajBuild OS 8609c30, source 0012_operational_integrity.sql
-- Keep balances in PostgreSQL so movement history and API limits cannot truncate sums.
create index stock_movements_item_project_idx on public.stock_movements(item_id,project_id);
create view public.inventory_balances with (security_invoker=true) as
select i.id, i.company_id, i.project_id, i.sku, i.name, i.unit, i.reorder_level,
  coalesce((
    select sum(m.quantity) from public.stock_movements m
    where m.item_id=i.id and m.project_id=i.project_id and m.company_id=i.company_id
  ),0) as balance
from public.inventory_items i;
-- Remove inherited API defaults on these new objects before granting the app's intended privileges.
revoke all privileges on table public.inventory_balances from public, anon, authenticated;
grant select on public.inventory_balances to authenticated;

alter table public.stock_movements add constraint stock_movement_direction
  check (movement_type='ADJUSTMENT' or (movement_type='RECEIPT' and quantity>0) or (movement_type='ISSUE' and quantity<0)) not valid;

-- Keep existing request identifiers and allocate new ones without a count race.
create sequence public.purchase_request_reference_seq;
select setval('public.purchase_request_reference_seq', greatest(1, coalesce((
  select max((substring(request_number from '^PR-([0-9]{1,15})$'))::bigint) from public.purchase_requests
),0)+1), false);

create function public.assign_purchase_request_reference() returns trigger
language plpgsql security definer set search_path='' as $$
declare reference text;
begin
  reference := nextval('public.purchase_request_reference_seq')::text;
  new.request_number := 'PR-' || lpad(reference,greatest(4,length(reference)),'0');
  return new;
end $$;

revoke all on function public.assign_purchase_request_reference() from public, anon, authenticated;
create trigger assign_purchase_request_reference before insert on public.purchase_requests
  for each row execute function public.assign_purchase_request_reference();

alter table public.purchase_requests add constraint purchase_request_project_key unique(id,company_id,project_id);
alter table public.purchase_orders add constraint purchase_order_request_project_fk
  foreign key (request_id,company_id,project_id) references public.purchase_requests(id,company_id,project_id) not valid;

update public.purchase_requests r set status='PO_CREATED' where status in ('DRAFT','SUBMITTED','APPROVED')
  and exists (select 1 from public.purchase_orders o where o.request_id=r.id and o.project_id=r.project_id and o.status<>'CANCELLED');
update public.purchase_requests set status='SUBMITTED' where status='DRAFT';
alter table public.purchase_requests alter column status set default 'SUBMITTED';

revoke update, delete on public.purchase_requests from authenticated;
revoke insert, update, delete on public.purchase_orders from authenticated;
drop policy purchase_write on public.purchase_requests;
drop policy po_write on public.purchase_orders;
create policy purchase_insert on public.purchase_requests for insert to authenticated with check (
  status='SUBMITTED' and requested_by=auth.uid()
  and (public.has_permission(company_id,project_id,'procurement.request') or public.has_permission(company_id,project_id,'procurement.manage'))
);

create function public.decide_purchase_request(p_company_id uuid,p_request_id uuid,p_decision text) returns void
language plpgsql security definer set search_path='' as $$
declare request public.purchase_requests;
begin
  if p_decision is null or p_decision not in ('APPROVED','REJECTED') then
    raise exception 'invalid purchase decision';
  end if;
  select * into request from public.purchase_requests where id=p_request_id and company_id=p_company_id for update;
  if not found or not public.has_permission(request.company_id,request.project_id,'procurement.manage') then
    raise exception 'purchase request is unavailable';
  end if;
  if request.status<>'SUBMITTED' then raise exception 'purchase request is not awaiting a decision'; end if;
  update public.purchase_requests set status=p_decision where id=request.id;
end $$;

create function public.issue_purchase_order(p_company_id uuid,p_project_id uuid,p_request_id uuid,p_vendor_id uuid,p_po_number text,p_amount_paise bigint) returns void
language plpgsql security definer set search_path='' as $$
declare request public.purchase_requests;
begin
  select * into request from public.purchase_requests
    where id=p_request_id and company_id=p_company_id and project_id=p_project_id for update;
  if not found or not public.has_permission(request.company_id,request.project_id,'procurement.manage') then
    raise exception 'purchase request is unavailable for this project';
  end if;
  if request.status<>'APPROVED' then raise exception 'purchase request must be approved before issuing a purchase order'; end if;
  if p_po_number is null or char_length(trim(p_po_number)) not between 3 and 40 then raise exception 'invalid PO number'; end if;
  insert into public.purchase_orders(company_id,project_id,request_id,vendor_id,po_number,amount_paise)
    values(request.company_id,request.project_id,request.id,p_vendor_id,trim(p_po_number),p_amount_paise);
  update public.purchase_requests set status='PO_CREATED' where id=request.id;
end $$;

revoke all on function public.decide_purchase_request(uuid,uuid,text), public.issue_purchase_order(uuid,uuid,uuid,uuid,text,bigint) from public, anon;
grant execute on function public.decide_purchase_request(uuid,uuid,text), public.issue_purchase_order(uuid,uuid,uuid,uuid,text,bigint) to authenticated;

create trigger audit_purchase_requests after insert or update or delete on public.purchase_requests
  for each row execute function public.audit_row();
create trigger audit_purchase_orders after insert or update or delete on public.purchase_orders
  for each row execute function public.audit_row();

revoke all privileges on sequence public.purchase_request_reference_seq from public, anon, authenticated;

-- Verify the login dependencies before refreshing PostgREST.
do $verify$
begin
  if not exists (select from public.roles where company_id is null and key='owner')
    or not has_table_privilege('authenticated','public.memberships','SELECT')
    or not has_table_privilege('authenticated','public.project_members','SELECT')
    or not has_function_privilege('authenticated','public.create_first_company(text,text,text,text,text,text)','EXECUTE')
    or has_function_privilege('anon','public.create_first_company(text,text,text,text,text,text)','EXECUTE') then
    raise exception 'Workspace access verification failed';
  end if;
end $verify$;
notify pgrst, 'reload schema';
