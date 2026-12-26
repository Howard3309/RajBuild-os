create table public.site_equipment(
 id uuid primary key default gen_random_uuid(),company_id uuid not null,project_id uuid not null,
 code text not null check(length(trim(code)) between 1 and 40),name text not null check(length(trim(name)) between 1 and 120),
 capacity numeric(4,2) not null check(capacity between 0.25 and 24), available boolean not null default true,
 unique(project_id,code),unique(id,project_id),foreign key(project_id,company_id) references public.projects(id,company_id)
);
alter table public.workers add unique(id,project_id);
create table public.resource_bookings(
 id uuid primary key default gen_random_uuid(),company_id uuid not null,project_id uuid not null,task_id uuid not null,
 worker_id uuid,equipment_id uuid, work_date date not null, hours numeric(4,2) not null check(hours between 0.01 and 24),
 actual_hours numeric(4,2) check(actual_hours between 0 and 24), recorded_by uuid references auth.users(id),
 created_by uuid not null default auth.uid() references auth.users(id),created_at timestamptz not null default now(),
 check(num_nonnulls(worker_id,equipment_id)=1),
 foreign key(worker_id,project_id) references public.workers(id,project_id),
 foreign key(equipment_id,project_id) references public.site_equipment(id,project_id),
 foreign key(task_id,project_id,company_id) references public.project_tasks(id,project_id,company_id)
);
create index worker_load on public.resource_bookings(project_id,worker_id,work_date);
create index equipment_load on public.resource_bookings(project_id,equipment_id,work_date);
create table public.material_requirements(
 id uuid primary key default gen_random_uuid(),company_id uuid not null,project_id uuid not null,task_id uuid not null,
 item_id uuid not null, quantity numeric(12,3) not null check(quantity>0 and quantity<>'NaN'),needed_on date not null,
 unique(task_id,item_id), foreign key(task_id,project_id,company_id) references public.project_tasks(id,project_id,company_id),
 foreign key(item_id,project_id) references public.inventory_items(id,project_id)
);
alter table public.stock_movements add column task_id uuid,
 add foreign key(task_id,item_id) references public.material_requirements(task_id,item_id),
 add check(task_id is null or movement_type='ISSUE');
create index task_consumption on public.stock_movements(task_id,item_id) where task_id is not null;

do $$
declare rel text;
begin
 foreach rel in array array['site_equipment','resource_bookings','material_requirements'] loop
  execute format('alter table public.%I enable row level security',rel);
  execute format('revoke all on public.%I from public,anon,authenticated',rel);
  execute format('grant select on public.%I to authenticated',rel);
 end loop;
end $$;
grant insert on public.site_equipment,public.material_requirements to authenticated;
grant update(available) on public.site_equipment to authenticated;
create policy equipment_view on public.site_equipment for select to authenticated using(public.has_permission(company_id,project_id,'projects.view'));
create policy equipment_manage on public.site_equipment for all to authenticated using(public.has_permission(company_id,project_id,'projects.manage')) with check(public.has_permission(company_id,project_id,'projects.manage'));
create policy bookings_view on public.resource_bookings for select to authenticated using(public.has_permission(company_id,project_id,'projects.view')
 and (public.has_permission(company_id,project_id,'projects.manage') or public.has_permission(company_id,project_id,'labour.manage') or public.has_permission(company_id,project_id,'sitereports.submit') or public.has_permission(company_id,project_id,'contractors.manage')));
create policy requirements_view on public.material_requirements for select to authenticated using(public.has_permission(company_id,project_id,'inventory.manage') or public.has_permission(company_id,project_id,'projects.manage'));
create policy requirements_manage on public.material_requirements for insert to authenticated with check(public.has_permission(company_id,project_id,'inventory.manage'));

-- Place hours in the earliest free slots in the approved task window. A single
-- transaction reserves the whole request or none of it. Never edit the schedule.
create function public.allocate_hours(cid uuid,pid uuid,tid uuid,worker uuid,machine uuid,first_day date,requested numeric,level_load boolean)
returns int language plpgsql security definer set search_path=pg_catalog as $$
declare t public.project_tasks; capacity numeric; days int[]; exclusions date[]; d date; used numeric; take numeric; slots int:=0;
begin
 if num_nonnulls(worker,machine)<>1 or requested is null or requested not between 0.01 and 10000 or requested<>round(requested,2)
   or first_day is null or not public.has_permission(cid,pid,case when worker is null then 'projects.manage' else 'labour.manage' end)
   then raise exception 'Invalid allocation or permission'; end if;
 select * into t from public.project_tasks where id=tid and company_id=cid and project_id=pid for update;
 if not found or t.status='completed' or first_day not between t.start_date and t.end_date or exists(select from public.project_tasks where parent_task_id=tid)
   then raise exception 'Choose an open leaf task and a day in its schedule'; end if;
 if worker is not null then
   select 8 into capacity from public.workers where id=worker and project_id=pid for update;
 else
   select e.capacity into capacity from public.site_equipment e where e.id=machine and project_id=pid and available for update;
 end if;
 if capacity is null then raise exception 'Resource is unavailable'; end if;
 select weekdays,holidays into days,exclusions from public.schedule_calendars where project_id=pid;
 d:=first_day;
 while d<=least(t.end_date,first_day+1095) and requested>0 loop
  if days is null or (extract(isodow from d)::int=any(days) and not d=any(exclusions)) then
    select coalesce(sum(hours),0) into used from public.resource_bookings where project_id=pid and work_date=d
      and (worker_id=worker or equipment_id=machine);
    take:=least(capacity-used,requested);
    if take>0 then
     insert into public.resource_bookings(company_id,project_id,task_id,worker_id,equipment_id,work_date,hours)
       values(cid,pid,tid,worker,machine,d,take);
     slots:=slots+1; requested:=requested-take;
    end if;
  end if;
  exit when level_load is not true;
  d:=d+1;
 end loop;
 if requested>0 then raise exception 'Insufficient working capacity. No hours booked'; end if;
 return slots;
end $$;

create function public.log_resource_hours(cid uuid,pid uuid,booking uuid,worked numeric)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare b public.resource_bookings; used numeric;
begin
 select * into b from public.resource_bookings where company_id=cid and project_id=pid and id=booking for update;
 if not found or not public.has_permission(cid,pid,case when b.worker_id is null then 'projects.manage' else 'labour.manage' end)
   then raise exception 'Booking unavailable';end if;
 if b.actual_hours is not null then raise exception 'Hours already recorded'; end if;
 if worked is null then delete from public.resource_bookings where id=b.id; return; end if;
 if b.work_date>(now() at time zone 'Asia/Kolkata')::date or worked not between 0 and 24 or round(worked,2)<>worked then raise exception 'Check actual hours and work date'; end if;
 if b.worker_id is not null then
   perform 1 from public.workers where id=b.worker_id for update;
   if worked>0 and not exists(select from public.labour_attendance where worker_id=b.worker_id and attendance_date=b.work_date and present)
      then raise exception 'Record attendance before worker hours'; end if;
 else perform 1 from public.site_equipment where id=b.equipment_id for update;
 end if;
 select coalesce(sum(actual_hours),0) into used from public.resource_bookings where work_date=b.work_date and
  (worker_id=b.worker_id or equipment_id=b.equipment_id);
 if used+worked>24 then raise exception 'Daily hours exceed 24'; end if;
 update public.resource_bookings set actual_hours=worked,recorded_by=auth.uid() where id=b.id;
end $$;
create function public.keep_attendance_hours() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 if not new.present then
   perform 1 from public.workers where id=new.worker_id for update;
   if exists(select from public.resource_bookings where worker_id=new.worker_id and work_date=new.attendance_date and actual_hours>0) then
     raise exception 'Worker hours already logged'; end if;
 end if;
 return new;
end $$;
create trigger keep_attendance_hours before update of present on public.labour_attendance for each row execute function public.keep_attendance_hours();
revoke execute on function public.keep_attendance_hours(),public.allocate_hours(uuid,uuid,uuid,uuid,uuid,date,numeric,boolean),
  public.log_resource_hours(uuid,uuid,uuid,numeric) from public,anon,authenticated;
grant execute on function public.allocate_hours(uuid,uuid,uuid,uuid,uuid,date,numeric,boolean),
  public.log_resource_hours(uuid,uuid,uuid,numeric) to authenticated;

-- Only operational aggregates go into site reports. Do not expose wage rates.
create function public.daily_inputs(cid uuid,pid uuid,report_day date)
returns jsonb language sql stable security definer set search_path=pg_catalog as $$
 select jsonb_build_object(
 'crew',(select count(*) from public.labour_attendance where project_id=pid and attendance_date=report_day and present),
 'workers_logged',(select count(*) from public.labour_attendance where project_id=pid and attendance_date=report_day),
 'hours',(select coalesce(sum(actual_hours),0) from public.resource_bookings where project_id=pid and work_date=report_day and worker_id is not null),
 'equipment',coalesce((select jsonb_agg(jsonb_build_object('name',e.code||' · '||e.name,'hours',b.actual_hours,'task',t.title))
   from public.resource_bookings b join public.site_equipment e on e.id=b.equipment_id join public.project_tasks t on t.id=b.task_id
   where b.project_id=pid and b.work_date=report_day and b.actual_hours is not null),'[]'),
 'materials',coalesce((select jsonb_agg(jsonb_build_object('name',i.name,'unit',i.unit,'qty',-m.quantity,'task',t.title))
   from public.stock_movements m join public.inventory_items i on i.id=m.item_id left join public.project_tasks t on t.id=m.task_id
   where m.project_id=pid and (m.created_at at time zone 'Asia/Kolkata')::date=report_day and m.movement_type='ISSUE'),'[]'))
 where public.has_permission(cid,pid,'sitereports.submit') and exists(select from public.projects where id=pid and company_id=cid)
$$;
revoke execute on function public.daily_inputs(uuid,uuid,date) from public,anon;
grant execute on function public.daily_inputs(uuid,uuid,date) to authenticated;
notify pgrst,'reload schema';

create function public.contractor_output(cid uuid,pid uuid)
returns table(task_id uuid, contractor text, unit text,verified numeric,hours numeric)
language sql stable security definer set search_path=pg_catalog as $$
 select s.task_id,c.name,s.uom,
   (select coalesce(sum(m.quantity),0) from public.site_measurements m where m.task_id=s.task_id and m.decision='verified'),
   (select coalesce(sum(b.actual_hours),0) from public.resource_bookings b where b.task_id=s.task_id and b.worker_id is not null)
 from public.activity_scopes s join public.contractors c on c.id=s.contractor_id
 where s.project_id=pid and s.company_id=cid and public.has_permission(cid,pid,'contractors.manage')
$$;
revoke execute on function public.contractor_output(uuid,uuid) from public,anon;
grant execute on function public.contractor_output(uuid,uuid) to authenticated;
