-- RajBuild OS 8609c30, source 0005_construction_modules.sql
-- RAJBUILD OS Module 02: vendors, BOQ, RA bills, budget revisions and DPR

alter table public.companies
  add column if not exists legal_name text,
  add column if not exists gstin text,
  add column if not exists state_code text,
  add column if not exists state_name text,
  add column if not exists city text;

alter table public.projects
  add column if not exists rera_number text,
  add column if not exists state_code text,
  add column if not exists state_name text,
  add column if not exists project_type text default 'RESIDENTIAL_HIGHRISE'
    check (project_type in ('RESIDENTIAL_HIGHRISE','COMMERCIAL_PARK','INDUSTRIAL_LOGISTICS','VILLA_TOWNSHIP')),
  add column if not exists original_budget_paise bigint,
  add column if not exists revised_budget_paise bigint;

alter table public.profiles
  add column if not exists designation text,
  add column if not exists active boolean not null default true;

insert into public.permissions (key,module,scope,description) values
 ('payments.submit','Finance','project','Submit vendor and RA payment requests'),
 ('budget.propose','Finance','project','Propose BOQ budget revisions')
on conflict (key) do nothing;

insert into public.roles (company_id,key,name,description,is_system) values
  (null,'finance_controller','Finance Controller','Controls GST/TDS payments and approved budget revisions.',true),
  (null,'external_auditor','External Auditor','Read-only financial and audit access.',true)
on conflict do nothing;

insert into public.role_permissions (role_id,permission_key)
select r.id,v.perm from (values
 ('project_manager','payments.submit'),('project_manager','budget.propose'),
 ('accountant','payments.submit'),('accountant','payments.approve'),
 ('owner','payments.submit'),('owner','budget.propose')
) as v(role_key,perm) join public.roles r on r.company_id is null and r.key=v.role_key
on conflict do nothing;

insert into public.role_permissions (role_id,permission_key)
select r.id,v.perm from (values
 ('finance_controller','projects.view'),('finance_controller','projects.manage'),
 ('finance_controller','boq.view'),('finance_controller','boq.manage'),
 ('finance_controller','budget.view'),('finance_controller','budget.manage'),
 ('finance_controller','expenses.create'),('finance_controller','expenses.approve'),
 ('finance_controller','payments.approve'),('finance_controller','procurement.request'),
 ('finance_controller','procurement.manage'),('finance_controller','documents.manage'),
 ('finance_controller','audit.view'),('finance_controller','ai.use'),
 ('external_auditor','projects.view'),('external_auditor','boq.view'),
 ('external_auditor','budget.view'),('external_auditor','documents.manage'),
 ('external_auditor','audit.view')
) as v(role_key,perm) join public.roles r on r.company_id is null and r.key=v.role_key
on conflict do nothing;

create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  trade_category text not null,
  gstin text not null,
  pan text,
  state_code text not null check (state_code ~ '^[0-9]{2}$'),
  state_name text not null,
  contractor_type text not null check (contractor_type in ('INDIVIDUAL_HUF','COMPANY_FIRM','PROFESSIONAL')),
  default_tds_section text not null check (default_tds_section in ('NONE','194C_INDIVIDUAL','194C_COMPANY','194J_PROFESSIONAL')),
  created_at timestamptz not null default now(),
  unique(company_id,gstin),
  unique(id,company_id)
);

create table public.boq_cost_heads (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  cost_code text not null,
  title text not null,
  original_budget_paise bigint not null check (original_budget_paise > 0),
  approved_amendments_paise bigint not null default 0,
  revised_budget_paise bigint not null check (revised_budget_paise > 0),
  created_at timestamptz not null default now(),
  unique(project_id,cost_code),
  unique(id,project_id),
  foreign key (project_id,company_id) references public.projects(id,company_id) on delete cascade
);

create table public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  cost_head_id uuid not null,
  vendor_id uuid not null,
  bill_number text not null,
  work_description text not null,
  taxable_paise bigint not null check (taxable_paise > 0),
  gst_rate_percent smallint not null check (gst_rate_percent in (0,5,12,18,28)),
  supply_type text not null check (supply_type in ('INTRA_STATE','INTER_STATE')),
  cgst_paise bigint not null default 0 check (cgst_paise >= 0),
  sgst_paise bigint not null default 0 check (sgst_paise >= 0),
  igst_paise bigint not null default 0 check (igst_paise >= 0),
  total_gst_paise bigint not null check (total_gst_paise = cgst_paise + sgst_paise + igst_paise),
  gross_invoice_paise bigint not null check (gross_invoice_paise = taxable_paise + total_gst_paise),
  tds_section text not null check (tds_section in ('NONE','194C_INDIVIDUAL','194C_COMPANY','194J_PROFESSIONAL')),
  tds_rate_percent numeric(5,2) not null check (tds_rate_percent >= 0),
  tds_paise bigint not null check (tds_paise >= 0),
  retention_percent numeric(5,2) not null check (retention_percent between 0 and 25),
  retention_paise bigint not null check (retention_paise >= 0),
  net_payable_paise bigint not null check (net_payable_paise = gross_invoice_paise-tds_paise-retention_paise and net_payable_paise > 0),
  status text not null default 'PENDING_APPROVAL' check (status in ('PENDING_APPROVAL','APPROVED','REJECTED','PAID')),
  submitted_by_user_id uuid not null references auth.users(id),
  submitted_at timestamptz not null default now(),
  reviewed_by_user_id uuid references auth.users(id),
  reviewed_at timestamptz,
  review_notes text,
  paid_by_user_id uuid references auth.users(id),
  paid_at timestamptz,
  utr_reference text,
  foreign key (project_id,company_id) references public.projects(id,company_id) on delete cascade,
  foreign key (cost_head_id,project_id) references public.boq_cost_heads(id,project_id) on delete restrict,
  foreign key (vendor_id,company_id) references public.vendors(id,company_id) on delete restrict,
  constraint payment_maker_checker check (reviewed_by_user_id is null or reviewed_by_user_id <> submitted_by_user_id),
  unique(company_id,project_id,bill_number)
);

create table public.budget_revisions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  cost_head_id uuid not null,
  revision_number text not null,
  delta_paise bigint not null check (delta_paise <> 0),
  justification text not null,
  status text not null default 'PENDING_APPROVAL' check (status in ('PENDING_APPROVAL','APPROVED','REJECTED')),
  submitted_by_user_id uuid not null references auth.users(id),
  submitted_at timestamptz not null default now(),
  reviewed_by_user_id uuid references auth.users(id),
  reviewed_at timestamptz,
  review_notes text,
  foreign key (project_id,company_id) references public.projects(id,company_id) on delete cascade,
  foreign key (cost_head_id,project_id) references public.boq_cost_heads(id,project_id) on delete restrict,
  constraint budget_maker_checker check (reviewed_by_user_id is null or reviewed_by_user_id <> submitted_by_user_id)
);

create table public.site_dprs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  report_date date not null,
  weather text not null check (weather in ('CLEAR','HUMID','LIGHT_RAIN','HEAVY_RAIN')),
  skilled_labour_count integer not null check (skilled_labour_count >= 0),
  unskilled_labour_count integer not null check (unskilled_labour_count >= 0),
  concrete_poured_cum numeric(10,2) not null check (concrete_poured_cum >= 0),
  steel_consumed_mt numeric(10,2) not null check (steel_consumed_mt >= 0),
  milestone_summary text not null,
  safety_incident_count integer not null default 0 check (safety_incident_count >= 0),
  logged_by_user_id uuid not null references auth.users(id),
  logged_at timestamptz not null default now(),
  foreign key (project_id,company_id) references public.projects(id,company_id) on delete cascade
);

alter table public.vendors enable row level security;
alter table public.boq_cost_heads enable row level security;
alter table public.payment_requests enable row level security;
alter table public.budget_revisions enable row level security;
alter table public.site_dprs enable row level security;

-- Remove inherited API defaults on these new objects before granting the app's intended privileges.
revoke all privileges on table public.vendors, public.boq_cost_heads, public.payment_requests, public.budget_revisions, public.site_dprs from public, anon, authenticated;
grant select,insert,update on public.vendors to authenticated;
grant select,insert,update on public.boq_cost_heads to authenticated;
grant select,insert,update on public.payment_requests to authenticated;
grant select,insert,update on public.budget_revisions to authenticated;
grant select,insert on public.site_dprs to authenticated;

create policy vendors_select on public.vendors for select to authenticated using (public.is_company_member(company_id));
create policy vendors_manage on public.vendors for all to authenticated
  using (public.has_permission(company_id,null,'procurement.manage'))
  with check (public.has_permission(company_id,null,'procurement.manage'));

create policy boq_select on public.boq_cost_heads for select to authenticated using (public.has_permission(company_id,project_id,'boq.view'));
create policy boq_write on public.boq_cost_heads for all to authenticated
  using (public.has_permission(company_id,project_id,'boq.manage'))
  with check (public.has_permission(company_id,project_id,'boq.manage'));

create policy payments_select on public.payment_requests for select to authenticated using (public.has_permission(company_id,project_id,'expenses.create') or public.has_permission(company_id,project_id,'expenses.approve') or public.has_permission(company_id,project_id,'payments.approve'));
create policy payments_insert on public.payment_requests for insert to authenticated
  with check (submitted_by_user_id=auth.uid() and (public.has_permission(company_id,project_id,'expenses.create') or public.has_permission(company_id,project_id,'payments.submit')));
create policy payments_update on public.payment_requests for update to authenticated
  using (public.has_permission(company_id,project_id,'expenses.approve') or public.has_permission(company_id,project_id,'payments.approve'))
  with check (public.has_permission(company_id,project_id,'expenses.approve') or public.has_permission(company_id,project_id,'payments.approve'));

create policy revisions_select on public.budget_revisions for select to authenticated using (public.has_permission(company_id,project_id,'budget.view'));
create policy revisions_insert on public.budget_revisions for insert to authenticated
  with check (submitted_by_user_id=auth.uid() and (public.has_permission(company_id,project_id,'budget.manage') or public.has_permission(company_id,project_id,'budget.propose')));
create policy revisions_update on public.budget_revisions for update to authenticated
  using (public.has_permission(company_id,project_id,'budget.manage'))
  with check (public.has_permission(company_id,project_id,'budget.manage'));

create policy dprs_select on public.site_dprs for select to authenticated using (public.has_permission(company_id,project_id,'sitereports.submit'));
create policy dprs_insert on public.site_dprs for insert to authenticated
  with check (logged_by_user_id=auth.uid() and public.has_permission(company_id,project_id,'sitereports.submit'));
