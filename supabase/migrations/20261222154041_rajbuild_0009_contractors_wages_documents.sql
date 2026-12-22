-- RajBuild OS 8609c30, source 0009_contractors_wages_documents.sql
-- Contractor work orders, wage approvals and storage-backed project documents

create table public.contractors (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  trade_category text not null,
  gstin text,
  pan text,
  state_code text,
  contact_name text,
  contact_phone text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique(id,company_id),
  unique(company_id,name)
);

create table public.work_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  contractor_id uuid not null,
  work_order_number text not null,
  title text not null,
  description text,
  scope_of_work text,
  contract_value_paise bigint not null check (contract_value_paise >= 0),
  start_date date,
  target_end_date date,
  status text not null default 'DRAFT' check (status in ('DRAFT','ISSUED','ACKNOWLEDGED','IN_PROGRESS','COMPLETED','CLOSED','CANCELLED')),
  created_at timestamptz not null default now(),
  foreign key (project_id,company_id) references public.projects(id,company_id) on delete cascade,
  foreign key (contractor_id,company_id) references public.contractors(id,company_id) on delete restrict,
  unique(id,company_id),
  unique(company_id,project_id,work_order_number)
);

create table public.work_order_milestones (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  work_order_id uuid not null,
  name text not null,
  amount_paise bigint not null check (amount_paise >= 0),
  due_date date,
  status text not null default 'PENDING' check (status in ('PENDING','SUBMITTED','APPROVED','PAID','REJECTED')),
  foreign key (work_order_id,company_id) references public.work_orders(id,company_id) on delete cascade
);

alter table public.contractors enable row level security;
alter table public.work_orders enable row level security;
alter table public.work_order_milestones enable row level security;

-- Remove inherited API defaults on these new objects before granting the app's intended privileges.
revoke all privileges on table public.contractors, public.work_orders, public.work_order_milestones from public, anon, authenticated;
grant select,insert,update on public.contractors,public.work_orders,public.work_order_milestones to authenticated;

create policy contractors_select on public.contractors for select to authenticated using (is_company_member(company_id));
create policy contractors_write on public.contractors for all to authenticated
  using (has_permission(company_id,null,'contractors.manage'))
  with check (has_permission(company_id,null,'contractors.manage'));
create policy work_orders_select on public.work_orders for select to authenticated using (has_permission(company_id,project_id,'contractors.manage'));
create policy work_orders_write on public.work_orders for all to authenticated
  using (has_permission(company_id,project_id,'contractors.manage'))
  with check (has_permission(company_id,project_id,'contractors.manage'));
create policy work_order_milestones_select on public.work_order_milestones for select to authenticated
  using (has_permission(company_id,(select project_id from work_orders w where w.id=work_order_id),'contractors.manage'));
create policy work_order_milestones_write on public.work_order_milestones for all to authenticated
  using (has_permission(company_id,(select project_id from work_orders w where w.id=work_order_id),'contractors.manage'))
  with check (has_permission(company_id,(select project_id from work_orders w where w.id=work_order_id),'contractors.manage'));

alter table public.wage_entries add column if not exists approved_by uuid references auth.users(id);
alter table public.wage_entries add column if not exists paid_by uuid references auth.users(id);
alter table public.wage_entries add column if not exists paid_at timestamptz;
alter table public.wage_entries add column if not exists period_note text;

alter table public.project_documents add column if not exists file_name text;
alter table public.project_documents add column if not exists file_size_bytes bigint check (file_size_bytes is null or file_size_bytes >= 0);
alter table public.project_documents add column if not exists mime_type text;
