-- RajBuild OS 8609c30, source 0007_operational_modules.sql
-- Modules: procurement, inventory, workforce, documents and notifications

create table public.purchase_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  request_number text not null,
  title text not null,
  description text,
  required_by date,
  status text not null default 'DRAFT' check (status in ('DRAFT','SUBMITTED','APPROVED','REJECTED','PO_CREATED','CANCELLED')),
  requested_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (project_id,company_id) references public.projects(id,company_id) on delete cascade,
  unique(id,company_id),
  unique(company_id,project_id,request_number)
);

create table public.purchase_request_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  request_id uuid not null,
  description text not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit text not null,
  estimated_unit_paise bigint not null check (estimated_unit_paise >= 0),
  foreign key (request_id,company_id) references public.purchase_requests(id,company_id) on delete cascade
);

create table public.quotations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  request_id uuid not null,
  vendor_id uuid not null,
  quote_number text not null,
  quoted_amount_paise bigint not null check (quoted_amount_paise >= 0),
  valid_until date,
  notes text,
  status text not null default 'PENDING' check (status in ('PENDING','SELECTED','REJECTED')),
  created_at timestamptz not null default now(),
  foreign key (request_id,company_id) references public.purchase_requests(id,company_id) on delete cascade,
  foreign key (vendor_id,company_id) references public.vendors(id,company_id) on delete restrict,
  unique(request_id,vendor_id,quote_number)
);

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  request_id uuid not null,
  vendor_id uuid not null,
  po_number text not null,
  amount_paise bigint not null check (amount_paise >= 0),
  status text not null default 'ISSUED' check (status in ('DRAFT','ISSUED','ACKNOWLEDGED','CLOSED','CANCELLED')),
  issued_at timestamptz not null default now(),
  foreign key (project_id,company_id) references public.projects(id,company_id) on delete cascade,
  foreign key (request_id,company_id) references public.purchase_requests(id,company_id) on delete restrict,
  foreign key (vendor_id,company_id) references public.vendors(id,company_id) on delete restrict,
  unique(company_id,project_id,po_number)
);

create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  project_id uuid not null,
  sku text not null,
  name text not null,
  unit text not null,
  reorder_level numeric(12,3) not null default 0,
  created_at timestamptz not null default now(),
  foreign key (project_id,company_id) references public.projects(id,company_id) on delete cascade,
  unique(id,project_id),
  unique(company_id,project_id,sku)
);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  item_id uuid not null,
  movement_type text not null check (movement_type in ('RECEIPT','ISSUE','ADJUSTMENT')),
  quantity numeric(12,3) not null check (quantity <> 0),
  reference text,
  notes text,
  actor_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (project_id,company_id) references public.projects(id,company_id) on delete cascade,
  foreign key (item_id,project_id) references public.inventory_items(id,project_id) on delete restrict
);

create table public.labour_attendance (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  attendance_date date not null,
  worker_name text not null,
  worker_type text not null check (worker_type in ('SKILLED','UNSKILLED','SUPERVISOR','CONTRACTOR')),
  present boolean not null default true,
  overtime_hours numeric(5,2) not null default 0 check (overtime_hours >= 0),
  wage_rate_paise bigint not null check (wage_rate_paise >= 0),
  logged_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (project_id,company_id) references public.projects(id,company_id) on delete cascade,
  unique(id,project_id),
  unique(project_id,attendance_date,worker_name)
);

create table public.wage_entries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  attendance_id uuid not null,
  period_start date not null,
  period_end date not null,
  gross_paise bigint not null check (gross_paise >= 0),
  deduction_paise bigint not null default 0 check (deduction_paise >= 0),
  net_paise bigint not null check (net_paise = gross_paise-deduction_paise),
  status text not null default 'CALCULATED' check (status in ('CALCULATED','APPROVED','PAID')),
  foreign key (project_id,company_id) references public.projects(id,company_id) on delete cascade,
  foreign key (attendance_id,project_id) references public.labour_attendance(id,project_id) on delete restrict
);

alter table public.project_documents
  add column if not exists storage_path text,
  add column if not exists document_type text;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.purchase_requests enable row level security;
alter table public.purchase_request_items enable row level security;
alter table public.quotations enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.inventory_items enable row level security;
alter table public.stock_movements enable row level security;
alter table public.labour_attendance enable row level security;
alter table public.wage_entries enable row level security;
alter table public.project_documents enable row level security;
alter table public.notifications enable row level security;

-- Remove inherited API defaults on these new objects before granting the app's intended privileges.
revoke all privileges on table public.purchase_requests, public.purchase_request_items, public.quotations, public.purchase_orders, public.inventory_items, public.stock_movements, public.labour_attendance, public.wage_entries, public.notifications from public, anon, authenticated;
grant select,insert,update on public.purchase_requests,public.purchase_request_items,public.quotations,public.purchase_orders to authenticated;
grant select,insert,update on public.inventory_items,public.stock_movements to authenticated;
grant select,insert,update on public.labour_attendance,public.wage_entries to authenticated;
grant select,insert,update on public.project_documents to authenticated;
grant select,update on public.notifications to authenticated;

create policy purchase_select on public.purchase_requests for select to authenticated using (has_permission(company_id,project_id,'procurement.request') or has_permission(company_id,project_id,'procurement.manage'));
create policy purchase_write on public.purchase_requests for all to authenticated
  using (has_permission(company_id,project_id,'procurement.manage'))
  with check (has_permission(company_id,project_id,'procurement.manage') and requested_by=auth.uid());

create policy purchase_item_select on public.purchase_request_items for select to authenticated using (exists(select 1 from purchase_requests r where r.id=request_id and r.company_id=company_id));
create policy purchase_item_write on public.purchase_request_items for all to authenticated using (has_permission(company_id,(select project_id from purchase_requests r where r.id=request_id),'procurement.manage')) with check (has_permission(company_id,(select project_id from purchase_requests r where r.id=request_id),'procurement.manage'));

create policy quotation_select on public.quotations for select to authenticated using (has_permission(company_id,(select project_id from purchase_requests r where r.id=request_id),'procurement.manage'));
create policy quotation_write on public.quotations for all to authenticated using (has_permission(company_id,(select project_id from purchase_requests r where r.id=request_id),'procurement.manage')) with check (has_permission(company_id,(select project_id from purchase_requests r where r.id=request_id),'procurement.manage'));

create policy po_select on public.purchase_orders for select to authenticated using (has_permission(company_id,project_id,'procurement.manage'));
create policy po_write on public.purchase_orders for all to authenticated using (has_permission(company_id,project_id,'procurement.manage')) with check (has_permission(company_id,project_id,'procurement.manage'));

create policy inventory_select on public.inventory_items for select to authenticated using (has_permission(company_id,project_id,'inventory.manage'));
create policy inventory_write on public.inventory_items for all to authenticated using (has_permission(company_id,project_id,'inventory.manage')) with check (has_permission(company_id,project_id,'inventory.manage'));
create policy stock_select on public.stock_movements for select to authenticated using (has_permission(company_id,project_id,'inventory.manage'));
create policy stock_write on public.stock_movements for all to authenticated using (has_permission(company_id,project_id,'inventory.manage') and actor_id=auth.uid()) with check (has_permission(company_id,project_id,'inventory.manage') and actor_id=auth.uid());

create policy labour_select on public.labour_attendance for select to authenticated using (has_permission(company_id,project_id,'labour.manage'));
create policy labour_write on public.labour_attendance for all to authenticated using (has_permission(company_id,project_id,'labour.manage') and logged_by=auth.uid()) with check (has_permission(company_id,project_id,'labour.manage') and logged_by=auth.uid());
create policy wage_select on public.wage_entries for select to authenticated using (has_permission(company_id,project_id,'labour.manage'));
create policy wage_write on public.wage_entries for all to authenticated using (has_permission(company_id,project_id,'labour.manage')) with check (has_permission(company_id,project_id,'labour.manage'));

create policy docs_select on public.project_documents for select to authenticated using (has_permission(company_id,project_id,'documents.manage') or has_permission(company_id,project_id,'projects.view'));
create policy docs_write on public.project_documents for all to authenticated using (has_permission(company_id,project_id,'documents.manage') and uploaded_by=auth.uid()) with check (has_permission(company_id,project_id,'documents.manage') and uploaded_by=auth.uid());

create policy notifications_own on public.notifications for select to authenticated using (user_id=auth.uid());
create policy notifications_update on public.notifications for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
