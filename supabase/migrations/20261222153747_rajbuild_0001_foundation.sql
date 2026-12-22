-- RajBuild OS 8609c30, source 0001_foundation.sql

-- This is a new installation. Stop if any user tables were added since the preflight.
do $guard$
begin
  if exists (select from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p','m','v','S')) then
    raise exception 'Existing public relations found. Check migration history first.';
  end if;
end $guard$;
-- RAJBUILD OS foundation: identity, tenancy, projects, invitations, audit, RLS.
-- Every company-owned row carries company_id; project-owned rows also carry project_id.

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  legal_name text,
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  timezone text not null default 'Asia/Kolkata',
  currency text not null default 'INR' check (currency = 'INR'),
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  phone text,
  created_at timestamptz not null default now()
);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, lower(new.email), coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create table public.permissions (
  key text primary key,
  module text not null,
  scope text not null check (scope in ('company', 'project')),
  description text not null
);

-- company_id null = system role template shared by all companies.
create table public.roles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete cascade,
  key text not null,
  name text not null,
  description text not null default '',
  is_system boolean not null default false,
  unique nulls not distinct (company_id, key)
);

create table public.role_permissions (
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_key text not null references public.permissions(key) on delete cascade,
  primary key (role_id, permission_key)
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role_id uuid not null references public.roles(id),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  unique (company_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  code text not null check (char_length(code) between 2 and 24),
  name text not null check (char_length(name) between 2 and 160),
  location text,
  status text not null default 'planning' check (status in ('planning', 'active', 'on_hold', 'completed')),
  start_date date,
  target_end_date date,
  contract_value_paise bigint check (contract_value_paise is null or contract_value_paise >= 0),
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  unique (company_id, code),
  unique (id, company_id)
);

create table public.project_members (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  user_id uuid not null,
  role_id uuid not null references public.roles(id),
  created_at timestamptz not null default now(),
  unique (project_id, user_id),
  foreign key (project_id, company_id) references public.projects (id, company_id) on delete cascade,
  foreign key (company_id, user_id) references public.memberships (company_id, user_id) on delete cascade
);
create index project_members_user_idx on public.project_members (user_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  email text not null check (email = lower(email)),
  role_id uuid not null references public.roles(id),
  project_grants jsonb not null default '[]',   -- [{ "project_id": uuid, "role_id": uuid }]
  token_hash text not null unique,              -- sha256 hex of the emailed token; the token itself is never stored
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  invited_by uuid not null references auth.users(id),
  expires_at timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now()
);
create unique index invitations_one_pending on public.invitations (company_id, email) where status = 'pending';

create table public.audit_logs (
  id bigint generated always as identity primary key,
  company_id uuid,
  actor_id uuid,
  action text not null,
  table_name text not null,
  record_id uuid,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_company_idx on public.audit_logs (company_id, created_at desc);

-- ---------------------------------------------------------------- helper functions

create function public.is_company_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships m where m.company_id = cid and m.user_id = auth.uid() and m.status = 'active')
$$;

-- Company-wide role grants apply everywhere; project roles apply to that project and never grant company-scope permissions.
create function public.has_permission(cid uuid, pid uuid, perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships m join role_permissions rp on rp.role_id = m.role_id
    where m.company_id = cid and m.user_id = auth.uid() and m.status = 'active' and rp.permission_key = perm
  ) or (
    pid is not null
    and exists (select 1 from permissions p where p.key = perm and p.scope = 'project')
    and exists (
      select 1 from memberships m
      join project_members pm on pm.company_id = m.company_id and pm.user_id = m.user_id
      join role_permissions rp on rp.role_id = pm.role_id
      where m.company_id = cid and m.user_id = auth.uid() and m.status = 'active'
        and pm.project_id = pid and rp.permission_key = perm
    )
  )
$$;

create function public.role_is_owner(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from roles r where r.id = rid and r.company_id is null and r.key = 'owner')
$$;

create function public.role_usable_in(rid uuid, cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from roles r where r.id = rid and (r.company_id is null or r.company_id = cid))
$$;

create function public.shares_company_with(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships a join memberships b on a.company_id = b.company_id
    where a.user_id = auth.uid() and b.user_id = uid and a.status = 'active'
  )
$$;

-- ---------------------------------------------------------------- audit + immutability triggers

create function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  j jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end) - 'token_hash';
  o jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - 'token_hash' end;
  n jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) - 'token_hash' end;
begin
  insert into audit_logs (company_id, actor_id, action, table_name, record_id, old_data, new_data)
  values (
    coalesce((j->>'company_id')::uuid, case when tg_table_name = 'companies' then (j->>'id')::uuid end),
    auth.uid(), tg_op, tg_table_name, (j->>'id')::uuid, o, n
  );
  return coalesce(new, old);
end $$;

create trigger audit_companies after insert or update or delete on public.companies for each row execute function public.audit_row();
create trigger audit_memberships after insert or update or delete on public.memberships for each row execute function public.audit_row();
create trigger audit_project_members after insert or update or delete on public.project_members for each row execute function public.audit_row();
create trigger audit_projects after insert or update or delete on public.projects for each row execute function public.audit_row();
create trigger audit_roles after insert or update or delete on public.roles for each row execute function public.audit_row();
create trigger audit_invitations after insert or update or delete on public.invitations for each row execute function public.audit_row();

create function public.audit_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'audit_logs is append-only';
end $$;
create trigger audit_logs_immutable before update or delete on public.audit_logs for each row execute function public.audit_append_only();

create function public.prevent_tenant_change() returns trigger language plpgsql as $$
begin
  if new.company_id is distinct from old.company_id then
    raise exception 'company_id cannot be changed';
  end if;
  if tg_table_name in ('memberships', 'project_members') and new.user_id is distinct from old.user_id then
    raise exception 'user_id cannot be changed';
  end if;
  return new;
end $$;
create trigger lock_tenant_projects before update on public.projects for each row execute function public.prevent_tenant_change();
create trigger lock_tenant_memberships before update on public.memberships for each row execute function public.prevent_tenant_change();
create trigger lock_tenant_project_members before update on public.project_members for each row execute function public.prevent_tenant_change();
create trigger lock_tenant_roles before update on public.roles for each row execute function public.prevent_tenant_change();

-- ---------------------------------------------------------------- RPCs

create function public.create_company(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid; owner_role uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select id into owner_role from roles where company_id is null and key = 'owner';
  insert into companies (name) values (p_name) returning id into cid;
  insert into memberships (company_id, user_id, role_id) values (cid, auth.uid(), owner_role);
  return cid;
end $$;

create function public.accept_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv invitations; g jsonb; pid uuid; rid uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into inv from invitations
   where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and status = 'pending' and expires_at > now();
  if not found then raise exception 'invitation is invalid or expired'; end if;
  if lower(coalesce(auth.jwt()->>'email', '')) <> inv.email then
    raise exception 'invitation was issued to a different email address';
  end if;
  insert into memberships (company_id, user_id, role_id) values (inv.company_id, auth.uid(), inv.role_id)
    on conflict (company_id, user_id) do nothing;
  for g in select * from jsonb_array_elements(inv.project_grants) loop
    pid := (g->>'project_id')::uuid; rid := (g->>'role_id')::uuid;
    if role_is_owner(rid) or not role_usable_in(rid, inv.company_id) then raise exception 'invalid project role in invitation'; end if;
    if not exists (select 1 from projects where id = pid and company_id = inv.company_id) then raise exception 'invalid project in invitation'; end if;
    insert into project_members (company_id, project_id, user_id, role_id) values (inv.company_id, pid, auth.uid(), rid)
      on conflict (project_id, user_id) do update set role_id = excluded.role_id;
  end loop;
  update invitations set status = 'accepted' where id = inv.id;
  return inv.company_id;
end $$;

revoke all on function public.create_company(text), public.accept_invitation(text) from public;
grant execute on function public.create_company(text), public.accept_invitation(text) to authenticated;
grant execute on function public.is_company_member(uuid), public.has_permission(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------- RLS

alter table public.companies enable row level security;
alter table public.profiles enable row level security;
alter table public.permissions enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.memberships enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.invitations enable row level security;
alter table public.audit_logs enable row level security;

grant usage on schema public to authenticated;
-- Remove inherited API defaults on these new objects before granting the app's intended privileges.
revoke all privileges on table public.companies, public.profiles, public.permissions, public.roles, public.role_permissions, public.memberships, public.projects, public.project_members, public.invitations, public.audit_logs from public, anon, authenticated;
grant select on public.companies, public.permissions, public.roles, public.role_permissions, public.profiles,
  public.memberships, public.projects, public.project_members, public.invitations, public.audit_logs to authenticated;
grant update on public.companies, public.profiles to authenticated;
grant insert, update, delete on public.roles, public.role_permissions, public.memberships, public.project_members to authenticated;
grant insert, update on public.projects, public.invitations to authenticated;
-- No client write access to audit_logs, and no direct insert into companies (use create_company).

create policy companies_select on public.companies for select to authenticated using (public.is_company_member(id));
create policy companies_update on public.companies for update to authenticated
  using (public.has_permission(id, null, 'company.manage')) with check (public.has_permission(id, null, 'company.manage'));

create policy profiles_select on public.profiles for select to authenticated using (id = auth.uid() or public.shares_company_with(id));
create policy profiles_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy permissions_select on public.permissions for select to authenticated using (true);

create policy roles_select on public.roles for select to authenticated
  using (company_id is null or public.is_company_member(company_id));
create policy roles_write on public.roles for all to authenticated
  using (company_id is not null and not is_system and public.has_permission(company_id, null, 'roles.manage'))
  with check (company_id is not null and not is_system and public.has_permission(company_id, null, 'roles.manage'));

create policy role_permissions_select on public.role_permissions for select to authenticated using (true);
create policy role_permissions_write on public.role_permissions for all to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id and r.company_id is not null and not r.is_system
                 and public.has_permission(r.company_id, null, 'roles.manage')))
  with check (exists (select 1 from public.roles r where r.id = role_id and r.company_id is not null and not r.is_system
                 and public.has_permission(r.company_id, null, 'roles.manage')));

-- Employees can never change their own membership; only company.manage holders can hand out the owner role.
create policy memberships_select on public.memberships for select to authenticated using (public.is_company_member(company_id));
create policy memberships_insert on public.memberships for insert to authenticated with check (
  public.has_permission(company_id, null, 'members.manage') and user_id <> auth.uid()
  and public.role_usable_in(role_id, company_id)
  and (not public.role_is_owner(role_id) or public.has_permission(company_id, null, 'company.manage')));
create policy memberships_update on public.memberships for update to authenticated
  using (public.has_permission(company_id, null, 'members.manage') and user_id <> auth.uid())
  with check (public.has_permission(company_id, null, 'members.manage') and user_id <> auth.uid()
    and public.role_usable_in(role_id, company_id)
    and (not public.role_is_owner(role_id) or public.has_permission(company_id, null, 'company.manage')));
create policy memberships_delete on public.memberships for delete to authenticated
  using (public.has_permission(company_id, null, 'members.manage') and user_id <> auth.uid());

create policy projects_select on public.projects for select to authenticated using (public.has_permission(company_id, id, 'projects.view'));
create policy projects_insert on public.projects for insert to authenticated
  with check (public.has_permission(company_id, null, 'projects.create') and created_by = auth.uid());
create policy projects_update on public.projects for update to authenticated
  using (public.has_permission(company_id, id, 'projects.manage')) with check (public.has_permission(company_id, id, 'projects.manage'));

create policy project_members_select on public.project_members for select to authenticated
  using (user_id = auth.uid() or public.has_permission(company_id, null, 'members.manage') or public.has_permission(company_id, project_id, 'projects.manage'));
create policy project_members_write on public.project_members for all to authenticated
  using (public.has_permission(company_id, null, 'members.manage') and user_id <> auth.uid())
  with check (public.has_permission(company_id, null, 'members.manage') and user_id <> auth.uid()
    and public.role_usable_in(role_id, company_id) and not public.role_is_owner(role_id));

create policy invitations_select on public.invitations for select to authenticated using (public.has_permission(company_id, null, 'members.invite'));
create policy invitations_insert on public.invitations for insert to authenticated with check (
  public.has_permission(company_id, null, 'members.invite') and invited_by = auth.uid() and status = 'pending'
  and public.role_usable_in(role_id, company_id)
  and (not public.role_is_owner(role_id) or public.has_permission(company_id, null, 'company.manage')));
create policy invitations_update on public.invitations for update to authenticated
  using (public.has_permission(company_id, null, 'members.invite'))
  with check (public.has_permission(company_id, null, 'members.invite') and status in ('pending', 'revoked'));

create policy audit_select on public.audit_logs for select to authenticated
  using (company_id is not null and public.has_permission(company_id, null, 'audit.view'));

-- Create only missing profiles for users registered before the sign-up trigger existed.
insert into public.profiles (id, email, full_name)
select id, lower(email), coalesce(raw_user_meta_data->>'full_name','') from auth.users
on conflict (id) do nothing;

revoke all privileges on sequence public.audit_logs_id_seq from public, anon, authenticated;

-- The hosted project grants API roles EXECUTE directly in addition to PUBLIC.
revoke execute on function public.is_company_member(uuid), public.has_permission(uuid,uuid,text),
  public.create_company(text), public.accept_invitation(text), public.role_is_owner(uuid),
  public.role_usable_in(uuid,uuid), public.shares_company_with(uuid) from public, anon;
grant execute on function public.role_is_owner(uuid), public.role_usable_in(uuid,uuid),
  public.shares_company_with(uuid) to authenticated;
revoke execute on function public.handle_new_user(), public.audit_row(), public.audit_append_only(),
  public.prevent_tenant_change() from public, anon, authenticated;
