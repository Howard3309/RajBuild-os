-- RajBuild OS 8609c30, source 0003_project_management.sql
-- RAJBUILD OS Module 01: project management

alter table public.projects
  add column progress_pct integer not null default 0
  constraint projects_progress_pct_check check (progress_pct between 0 and 100);

create table public.project_milestones (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  name text not null check (char_length(name) between 2 and 160),
  due_date date,
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'completed', 'blocked')),
  sort_order integer not null default 0,
  completed_at timestamptz,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  unique (project_id, name),
  foreign key (project_id, company_id) references public.projects (id, company_id) on delete cascade
);
create index project_milestones_project_idx on public.project_milestones (project_id, sort_order);

create table public.project_documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  title text not null check (char_length(title) between 2 and 160),
  document_type text not null default 'other',
  external_url text,
  file_name text,
  file_size_bytes bigint check (file_size_bytes is null or file_size_bytes >= 0),
  uploaded_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  check ((external_url is null) <> (file_name is null)),
  foreign key (project_id, company_id) references public.projects (id, company_id) on delete cascade
);
create index project_documents_project_idx on public.project_documents (project_id, created_at desc);

create table public.project_activity (
  id bigint generated always as identity primary key,
  company_id uuid not null,
  project_id uuid not null,
  actor_id uuid references auth.users(id),
  action text not null,
  summary text not null,
  created_at timestamptz not null default now(),
  foreign key (project_id, company_id) references public.projects (id, company_id) on delete cascade
);
create index project_activity_project_idx on public.project_activity (project_id, created_at desc);

alter table public.project_milestones enable row level security;
alter table public.project_documents enable row level security;
alter table public.project_activity enable row level security;

-- Remove inherited API defaults on these new objects before granting the app's intended privileges.
revoke all privileges on table public.project_milestones, public.project_documents, public.project_activity from public, anon, authenticated;
grant select, insert, update, delete on public.project_milestones to authenticated;
grant select, insert, update, delete on public.project_documents to authenticated;
grant select, insert on public.project_activity to authenticated;

create policy project_milestones_select on public.project_milestones for select to authenticated
  using (public.has_permission(company_id, project_id, 'projects.view'));
create policy project_milestones_write on public.project_milestones for all to authenticated
  using (public.has_permission(company_id, project_id, 'projects.manage'))
  with check (public.has_permission(company_id, project_id, 'projects.manage') and created_by = auth.uid());

create policy project_documents_select on public.project_documents for select to authenticated
  using (public.has_permission(company_id, project_id, 'projects.view'));
create policy project_documents_write on public.project_documents for all to authenticated
  using (public.has_permission(company_id, project_id, 'documents.manage'))
  with check (public.has_permission(company_id, project_id, 'documents.manage') and uploaded_by = auth.uid());

create policy project_activity_select on public.project_activity for select to authenticated
  using (public.has_permission(company_id, project_id, 'projects.view'));
create policy project_activity_insert on public.project_activity for insert to authenticated
  with check (public.has_permission(company_id, project_id, 'projects.manage') and actor_id = auth.uid());

create trigger audit_project_milestones after insert or update or delete on public.project_milestones for each row execute function public.audit_row();
create trigger audit_project_documents after insert or update or delete on public.project_documents for each row execute function public.audit_row();

create trigger lock_tenant_project_milestones before update on public.project_milestones for each row execute function public.prevent_tenant_change();
create trigger lock_tenant_project_documents before update on public.project_documents for each row execute function public.prevent_tenant_change();

revoke all privileges on sequence public.project_activity_id_seq from public, anon, authenticated;
