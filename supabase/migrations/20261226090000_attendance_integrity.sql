create table public.workers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  code text not null check (code ~ '^[A-Z0-9][A-Z0-9_-]{0,39}$'),
  name text not null check (length(trim(name)) > 0),
  foreign key (project_id,company_id) references public.projects(id,company_id) on delete cascade,
  unique(project_id,code),
  unique(id,project_id,name)
);
alter table public.workers enable row level security;
revoke all on public.workers from public,anon,authenticated;
grant select, insert on public.workers to authenticated;
create policy workers_manage on public.workers for all to authenticated
  using (public.has_permission(company_id,project_id,'labour.manage'))
  with check (public.has_permission(company_id,project_id,'labour.manage'));

-- Preserve historical snapshots. Legacy codes need site review for namesakes.
insert into public.workers(company_id,project_id,name,code)
select company_id,project_id,worker_name,'LEGACY-'||row_number() over(order by project_id,worker_name)
from public.labour_attendance group by company_id,project_id,worker_name;
alter table public.labour_attendance add column worker_id uuid,
  add column overtime_paise bigint;
update public.labour_attendance a set worker_id=w.id,
  overtime_paise=case when a.overtime_hours=0 then 0 end
from public.workers w where w.project_id=a.project_id and w.name=a.worker_name;
alter table public.labour_attendance
  drop constraint labour_attendance_project_id_attendance_date_worker_name_key,
  alter column worker_id set not null,
  alter column overtime_paise set default 0,
  add foreign key(worker_id,project_id,worker_name) references public.workers(id,project_id,name),
  add unique(project_id,attendance_date,worker_id),
  add constraint valid_overtime check (
    overtime_hours between 0 and 24 and overtime_paise is not null
    and ((overtime_hours=0 and overtime_paise=0) or
         (present and overtime_hours>0 and overtime_paise>0))
  ) not valid;
create index attendance_history on public.labour_attendance(company_id,attendance_date desc,id);

-- One daily wage per attendance. Preserve historical payroll for reconciliation.
create unique index one_daily_wage on public.wage_entries(attendance_id);
create function public.verify_daily_wage() returns trigger language plpgsql
set search_path=pg_catalog as $$
declare a public.labour_attendance;
begin
  if tg_op='UPDATE' and (old.attendance_id<>new.attendance_id or old.status='PAID'
      or (old.status='APPROVED' and (new.status<>'PAID' or old.net_paise<>new.net_paise))) then
    raise exception 'Cannot reassign or rewrite a finalized wage';
  end if;
  select * into a from public.labour_attendance where id=new.attendance_id for update;
  if not found or not a.present or a.overtime_paise is null
     or new.period_start<>a.attendance_date or new.period_end<>a.attendance_date
     or new.gross_paise<>a.wage_rate_paise+a.overtime_paise or new.net_paise<0 then
    raise exception 'Wage does not match attendance';
  end if;
  return new;
end $$;
create trigger verify_daily_wage before insert or update on public.wage_entries
  for each row execute function public.verify_daily_wage();

create function public.guard_attendance() returns trigger language plpgsql
security definer set search_path=pg_catalog as $$
begin
  if new.worker_id<>old.worker_id or new.attendance_date<>old.attendance_date or new.id<>old.id
     or exists(select 1 from public.wage_entries where attendance_id=old.id) then
    raise exception 'Attendance identity or linked wage is locked';
  end if;
  return new;
end $$;
create trigger guard_attendance before update on public.labour_attendance
  for each row execute function public.guard_attendance();
revoke execute on function public.guard_attendance(),public.verify_daily_wage() from public,anon,authenticated;

create view public.labour_costs with (security_invoker=true) as
select a.*,w.code, e.status as wage_status,e.net_paise,
  case when not a.present then 0 else a.wage_rate_paise+a.overtime_paise end as earned_paise,
  case when a.overtime_paise is null or a.overtime_hours>24 or (not a.present and a.overtime_hours>0) then 'REVIEW'
       when e.id is null then case when a.present then 'UNPOSTED' else 'ABSENT' end
       when not a.present or e.gross_paise<>a.wage_rate_paise+a.overtime_paise or e.net_paise<0
         or e.period_start<>a.attendance_date or e.period_end<>a.attendance_date then 'MISMATCH'
       else 'MATCHED' end as reconciliation
from public.labour_attendance a join public.workers w on w.id=a.worker_id
left join public.wage_entries e on e.attendance_id=a.id;
revoke all on public.labour_costs from public, anon, authenticated;
grant select on public.labour_costs to authenticated;
