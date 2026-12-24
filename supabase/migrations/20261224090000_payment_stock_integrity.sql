-- Existing clients can omit the date during the deployment transition.
alter table public.payment_requests add column invoice_date date;
update public.payment_requests set invoice_date = (submitted_at at time zone 'Asia/Kolkata')::date;
alter table public.payment_requests
  alter column invoice_date set not null,
  alter column invoice_date set default ((now() at time zone 'Asia/Kolkata')::date),
  drop constraint payment_requests_company_id_project_id_bill_number_key;

-- April to March, based on invoice date, independently of project allocation.
create unique index vendor_invoice_year on public.payment_requests
  (company_id, vendor_id, upper(trim(bill_number)),
   (extract(year from invoice_date - interval '3 months')));

alter table public.payment_requests add constraint bill_calculations check (
  total_gst_paise = round(taxable_paise::numeric * gst_rate_percent / 100)
  and case when supply_type = 'INTRA_STATE' then
    igst_paise = 0 and cgst_paise = total_gst_paise / 2
    else igst_paise = total_gst_paise end
  and tds_rate_percent = case tds_section
    when 'NONE' then 0 when '194C_INDIVIDUAL' then 1
    when '194C_COMPANY' then 2 when '194J_PROFESSIONAL' then 10 end
  and tds_paise = round(taxable_paise * tds_rate_percent / 100)
  and retention_paise = round(taxable_paise * retention_percent / 100)
) not valid;

-- Corrections use compensating entries. Serialize withdrawals on the item row.
revoke update on public.stock_movements from authenticated;
create function public.check_stock_balance() returns trigger
language plpgsql set search_path = pg_catalog, public as $$
declare available numeric;
begin
  if new.quantity = 'NaN'::numeric then raise exception 'Invalid stock quantity'; end if;
  if new.quantity < 0 then
    perform 1 from public.inventory_items where id = new.item_id
      and project_id = new.project_id and company_id = new.company_id for update;
    if not found then raise exception 'Stock item unavailable'; end if;
    select coalesce(sum(quantity),0) into available from public.stock_movements
      where item_id = new.item_id and project_id = new.project_id and company_id = new.company_id;
    if available + new.quantity < 0 then raise exception 'Insufficient stock'; end if;
  end if;
  return new;
end $$;
revoke execute on function public.check_stock_balance() from public, anon, authenticated;
create trigger check_stock_balance before insert on public.stock_movements
  for each row execute function public.check_stock_balance();
