-- A location is a materialised path. Empty trailing components mean shared work.
create table public.site_locations(
 id uuid primary key default gen_random_uuid(), company_id uuid not null, project_id uuid not null,
 tower text not null check(length(trim(tower)) between 1 and 60),
 block text not null default '' check(length(block)<=60),
 floor_name text not null default '' check(length(floor_name)<=60 and (floor_name='' or block<>'')),
 unit_name text not null default '' check(length(unit_name)<=60 and (unit_name='' or floor_name<>'')),
 unique(id,project_id), foreign key(project_id,company_id) references public.projects(id,company_id)
);
create unique index unique_site_path on public.site_locations(project_id,lower(trim(tower)),lower(trim(block)),lower(trim(floor_name)),lower(trim(unit_name)));

create table public.activity_scopes(
 company_id uuid not null, project_id uuid not null, task_id uuid primary key,
 location_id uuid not null, head_id uuid not null, contractor_id uuid,
 planned_qty numeric(14,3) not null check(planned_qty>0 and planned_qty<>'NaN'),
 uom text not null check(length(trim(uom)) between 1 and 20),
 checklist text[] not null check(cardinality(checklist) between 1 and 20),
 unique(task_id,project_id,company_id),
 foreign key(task_id,project_id,company_id) references public.project_tasks(id,project_id,company_id),
 foreign key(location_id,project_id) references public.site_locations(id,project_id),
 foreign key(head_id,project_id) references public.boq_cost_heads(id,project_id),
 foreign key(contractor_id,company_id) references public.contractors(id,company_id)
);
create table public.site_measurements(
 id uuid primary key default gen_random_uuid(), company_id uuid not null,project_id uuid not null,task_id uuid not null,
 work_date date not null, quantity numeric(14,3) not null check(quantity>0 and quantity<>'NaN'),
 note text not null check(length(trim(note)) between 2 and 1000),
 photo_path text unique, latitude numeric(9,6),longitude numeric(9,6), accuracy_m numeric(10,2),
 located_at timestamptz,
 submitted_at timestamptz not null default clock_timestamp(),submitted_by uuid not null default auth.uid() references auth.users(id),
 decision text not null default 'pending' check(decision in ('pending','verified','rejected')),
 inspected_by uuid references auth.users(id), inspected_at timestamptz, passed int[], review text,
 foreign key(task_id,project_id,company_id) references public.activity_scopes(task_id,project_id,company_id),
 check(inspected_by is distinct from submitted_by),
 check((photo_path is null and latitude is null and longitude is null and accuracy_m is null and located_at is null)
    or (photo_path is not null and latitude is not null and longitude is not null and located_at is not null
      and latitude between -90 and 90 and longitude between -180 and 180 and accuracy_m is not null and accuracy_m between 0 and 1000000))
);
create index measurements_day on public.site_measurements(company_id,project_id,work_date,decision);
create index measurements_task on public.site_measurements(task_id,decision);

do $$
declare rel text;
begin
 foreach rel in array array['site_locations','activity_scopes','site_measurements'] loop
  execute format('alter table public.%I enable row level security',rel);
  execute format('revoke all on public.%I from public,anon,authenticated',rel);
  execute format('grant select on public.%I to authenticated',rel);
 end loop;
end $$;
grant insert on public.site_locations,public.activity_scopes to authenticated;
grant insert(company_id,project_id,task_id,work_date,quantity,note,photo_path,latitude,longitude,accuracy_m,located_at)
 on public.site_measurements to authenticated;
create policy location_read on public.site_locations for select to authenticated using(public.has_permission(company_id,project_id,'projects.view'));
create policy location_add on public.site_locations for insert to authenticated with check(public.has_permission(company_id,project_id,'projects.manage'));
create policy scope_read on public.activity_scopes for select to authenticated using(public.has_permission(company_id,project_id,'projects.view'));
create policy scope_add on public.activity_scopes for insert to authenticated with check(public.has_permission(company_id,project_id,'projects.manage')
 and public.has_permission(company_id,project_id,'boq.view') and (contractor_id is null or public.has_permission(company_id,project_id,'contractors.manage')));
create policy evidence_read on public.site_measurements for select to authenticated using(public.has_permission(company_id,project_id,'sitereports.submit')
 or public.has_permission(company_id,project_id,'quality.manage'));
create policy evidence_add on public.site_measurements for insert to authenticated with check(public.has_permission(company_id,project_id,'sitereports.submit') and submitted_by=auth.uid());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('site-evidence','site-evidence',false,4194304,array['image/jpeg']);
create policy site_photo_add on storage.objects for insert to authenticated with check(bucket_id='site-evidence'
 and split_part(storage.objects.name,'/',3)=auth.uid()::text
 and exists(select from public.projects p where p.company_id::text=split_part(storage.objects.name,'/',1)
 and p.id::text=split_part(storage.objects.name,'/',2) and public.has_permission(p.company_id,p.id,'sitereports.submit')));
create policy site_photo_read on storage.objects for select to authenticated using(bucket_id='site-evidence'
 and exists(select from public.projects p where p.company_id::text=split_part(storage.objects.name,'/',1)
 and p.id::text=split_part(storage.objects.name,'/',2) and (public.has_permission(p.company_id,p.id,'sitereports.submit') or public.has_permission(p.company_id,p.id,'quality.manage'))));
create policy site_photo_cleanup on storage.objects for delete to authenticated using(bucket_id='site-evidence'
 and split_part(storage.objects.name,'/',3)=auth.uid()::text
 and exists(select from public.projects p where p.id::text=split_part(storage.objects.name,'/',2) and p.company_id::text=split_part(storage.objects.name,'/',1) and public.has_permission(p.company_id,p.id,'sitereports.submit'))
 and not exists(select from public.site_measurements m where m.photo_path=storage.objects.name));

create function public.validate_activity_scope() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform 1 from public.project_tasks where id=new.task_id and company_id=new.company_id and project_id=new.project_id
   and status='planned' for update;
 if not found or exists(select from public.project_tasks where parent_task_id=new.task_id) then
   raise exception 'Choose a planned task without subtasks'; end if;
 if exists(select from unnest(new.checklist) item where item is null or length(trim(item)) not between 1 and 160) then
   raise exception 'Invalid inspection checklist'; end if;
 return new;
end $$;
create trigger validate_scope before insert on public.activity_scopes for each row execute function public.validate_activity_scope();

create function public.check_site_measurement() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare capacity numeric;
begin
 if new.work_date>(now() at time zone 'Asia/Kolkata')::date then raise exception 'Work date cannot be in the future'; end if;
 select planned_qty into capacity from public.activity_scopes where task_id=new.task_id and project_id=new.project_id and company_id=new.company_id for update;
 if not found or new.quantity+(select coalesce(sum(quantity),0) from public.site_measurements where task_id=new.task_id and decision<>'rejected')>capacity
   then raise exception 'Quantity exceeds unreported balance'; end if;
 if new.photo_path is not null and (not starts_with(new.photo_path,new.company_id::text||'/'||new.project_id::text||'/'||auth.uid()::text||'/')
  or new.located_at not between now()-interval '30 minutes' and now()+interval '2 minutes'
  or not exists(select from storage.objects where bucket_id='site-evidence' and name=new.photo_path))
  then raise exception 'Attach a new photo and refresh location'; end if;
 return new;
end $$;
create trigger guard_measurement before insert on public.site_measurements for each row execute function public.check_site_measurement();

-- A measured leaf can only report progress backed by approved increments.
create function public.guard_measured_task() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare qty numeric; pct int;
begin
 if tg_op='INSERT' then
   if new.parent_task_id is not null then
     perform 1 from public.project_tasks where id=new.parent_task_id for update;
     if exists(select from public.activity_scopes where task_id=new.parent_task_id) then raise exception 'Measured tasks must stay leaves'; end if;
   end if;
   return new;
 end if;
 select planned_qty into qty from public.activity_scopes where task_id=new.id;
 if found then
   select floor(coalesce(sum(quantity),0)*100/qty) into pct from public.site_measurements where task_id=new.id and decision='verified';
   if pct<>new.progress_pct or (old.status<>new.status and new.status in ('planned','in_progress') and pct=0 and not exists(select from public.site_measurements where task_id=new.id and decision='verified') and old.status<>'blocked') then
     raise exception 'Measured progress requires inspection'; end if;
 end if;
 return new;
end $$;
create trigger measured_progress before insert or update of progress_pct,status on public.project_tasks for each row execute function public.guard_measured_task();

create function public.inspect_measurement(cid uuid,pid uuid,entry uuid,approve boolean,checks int[],notes text)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare m public.site_measurements; s public.activity_scopes; t public.project_tasks; total numeric; first_day date; last_day date; pct smallint;
begin
 if not public.has_permission(cid,pid,'quality.manage') or not public.has_permission(cid,pid,'tasks.manage') then raise exception 'Inspection permission required'; end if;
 select * into m from public.site_measurements where id=entry and project_id=pid and company_id=cid for update;
 if not found or m.decision<>'pending' then raise exception 'Measurement unavailable or already decided'; end if;
 if m.submitted_by=auth.uid() then raise exception 'A different engineer must inspect this entry'; end if;
 select * into s from public.activity_scopes where task_id=m.task_id for update;
 select * into t from public.project_tasks where id=m.task_id for update;
 if approve is null or checks is null or length(trim(coalesce(notes,''))) not between 2 and 500 then raise exception 'Enter inspection notes'; end if;
 if approve and not checks @> array(select generate_series(1,cardinality(s.checklist))) then raise exception 'Pass every inspection item before verification'; end if;
 update public.site_measurements set decision=case when approve then 'verified' else 'rejected' end,
  passed=checks,review=trim(notes),inspected_at=clock_timestamp(),inspected_by=auth.uid() where id=m.id;
 if approve then
   select sum(quantity),min(work_date),max(work_date) into total,first_day,last_day from public.site_measurements where task_id=t.id and decision='verified';
   if total>s.planned_qty then raise exception 'Quantity exceeds unreported balance'; end if;
   pct:=floor(100*total/s.planned_qty);
   perform public.update_project_task(cid,pid,t.id,t.title,t.description,t.owner_user_id,
     case when pct=100 then 'completed' else 'in_progress' end,pct);
   update public.project_tasks set actual_start=first_day,actual_finish=case when pct=100 then last_day end where id=t.id;
 end if;
end $$;
revoke execute on function public.validate_activity_scope(),public.check_site_measurement(),public.guard_measured_task(),
 public.inspect_measurement(uuid,uuid,uuid,boolean,int[],text) from public,anon,authenticated;
grant execute on function public.inspect_measurement(uuid,uuid,uuid,boolean,int[],text) to authenticated;

-- Reporting days are derived from accepted field records and manual DPRs.
create view public.report_coverage with(security_invoker=true) as
 select company_id,project_id,report_date from public.site_dprs
 union select company_id,project_id,work_date from public.site_measurements where decision='verified';
revoke all on public.report_coverage from public,anon,authenticated;
grant select on public.report_coverage to authenticated;

-- Previous seven closed calendar days, excluding pre-project and nonworking dates.
create view public.missing_site_reports with (security_invoker=true) as
select p.company_id,p.id project_id,p.name,days.d report_date
from public.projects p left join public.schedule_calendars c on c.project_id=p.id
cross join lateral (select (now() at time zone 'Asia/Kolkata')::date-n d from generate_series(1,7) n) days
where p.status='active' and public.has_permission(p.company_id,p.id,'sitereports.submit')
 and days.d>=greatest(p.start_date,(p.created_at at time zone 'Asia/Kolkata')::date)
 and (c.project_id is null or (extract(isodow from days.d)::int=any(c.weekdays) and not days.d=any(c.holidays)))
 and not exists(select from public.report_coverage r where r.project_id=p.id and r.report_date=days.d);
revoke all on public.missing_site_reports from public,anon,authenticated;
grant select on public.missing_site_reports to authenticated;
