-- The execution programme is revisioned separately from the owner's approved date baseline.
create table public.execution_plans(
 company_id uuid not null,project_id uuid not null, revision int not null check(revision>0),
 programme jsonb not null, planned_finish timestamp not null, author uuid not null default auth.uid() references auth.users(id),
 published_at timestamptz not null default clock_timestamp(), primary key(project_id,revision),
 foreign key(project_id,company_id) references public.projects(id,company_id) on delete cascade
);
create table public.execution_events(
 id uuid primary key, sequence_no bigint generated always as identity unique, company_id uuid not null,project_id uuid not null,
 revision int not null,kind text not null,activity uuid,resource uuid,day date not null, qty numeric(18,3),
 note text not null default '',reason text not null default '',responsible text not null default '',due date, related uuid,
 windows jsonb, actor uuid not null default auth.uid() references auth.users(id), recorded_at timestamptz not null default clock_timestamp(),
 foreign key(project_id,company_id) references public.projects(id,company_id) on delete cascade,
 foreign key(project_id,revision) references public.execution_plans(project_id,revision),
 check(length(note)<=2000 and length(reason)<=120 and length(responsible)<=120),
 check(qty is null or (qty>0 and qty<=10000000000))
);
create index execution_by_project on public.execution_events(project_id,sequence_no);
create index execution_activity on public.execution_events(project_id,activity,day,kind);
create index execution_clock on public.execution_events(project_id,resource,sequence_no desc) where resource is not null;
create unique index one_week_lock on public.execution_events(project_id,day) where kind='freeze';
create unique index close_once on public.execution_events(related) where kind='resolve';
create unique index carry_once on public.execution_events(related) where kind='plan' and related is not null;
create table public.execution_snapshots(
 company_id uuid not null,project_id uuid not null, day date not null, revision int not null,
 progress int not null, completed int not null, total int not null, frozen int not null, delivered int not null,
 official jsonb not null, captured_at timestamptz not null default clock_timestamp(),
 primary key(project_id,day),foreign key(project_id,revision) references public.execution_plans(project_id,revision),
 foreign key(project_id,company_id) references public.projects(id,company_id) on delete cascade
);
create table public.execution_alerts(
 company_id uuid not null,project_id uuid not null, commitment uuid primary key references public.execution_events(id) on delete cascade,
 day date not null, created_at timestamptz not null default clock_timestamp(),
 foreign key(project_id,company_id) references public.projects(id,company_id) on delete cascade
);
do $$
declare rel text;
begin
 foreach rel in array array['execution_plans','execution_events','execution_snapshots','execution_alerts'] loop
  execute format('alter table public.%I enable row level security',rel);
  execute format('revoke all on public.%I from public,anon,authenticated',rel);
  execute format('grant select on public.%I to authenticated',rel);
  execute format('create policy execution_read on public.%I for select to authenticated using(public.has_permission(company_id,project_id,''projects.view'')%s)',rel,
   case when rel='execution_events' then ' and (kind not in (''in'',''out'') or public.has_permission(company_id,project_id,''labour.manage''))' else '' end);
  if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
   execute format('alter publication supabase_realtime add table public.%I',rel);
  end if;
 end loop;
end $$;

create function public.publish_execution(cid uuid,pid uuid,expected int,body jsonb,finish timestamp)
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare rev int; count_nodes int;task_ids uuid[]; leaves uuid[];units jsonb;
begin
 if not public.has_permission(cid,pid,'projects.manage') or not public.has_permission(cid,pid,'projects.view') then raise exception 'Project manager required';end if;
 perform 1 from public.projects where company_id=cid and id=pid and status<>'completed' for update;
 if not found then raise exception 'Project closed or unavailable';end if;
 select coalesce(max(revision),0) into rev from public.execution_plans where project_id=pid;
 if expected is distinct from rev then raise exception 'Newer programme published. Reload before saving.';end if;
 if jsonb_typeof(body->'nodes') is distinct from 'array' or jsonb_typeof(body->'shifts') is distinct from 'array'
  or jsonb_array_length(body->'shifts') not between 1 and 30 or octet_length(body::text)>4000000
  or jsonb_array_length(body->'nodes') not between 1 and 3000 then raise exception 'Invalid programme';end if;
 select count(distinct (n->>'id')::uuid),array_agg((n->>'id')::uuid),array_agg((n->>'id')::uuid) filter(where n->>'group'='false'),
 jsonb_object_agg(n->>'id',n->>'unit')
 into count_nodes,task_ids,leaves,units from jsonb_array_elements(body->'nodes') n;
 if count_nodes<>jsonb_array_length(body->'nodes') or leaves is null then raise exception 'Add at least one activity and use distinct IDs';end if;
 if exists(select from jsonb_array_elements(body->'nodes') n where
  (n->>'source' is not null and not exists(select from public.project_tasks t where t.id=(n->>'source')::uuid and t.project_id=pid and t.company_id=cid and n->>'id'=n->>'source'))
  or (n->>'location' is not null and not exists(select from public.site_locations l where l.id=(n->>'location')::uuid and l.project_id=pid))
  or ((n->>'parent') is not null and not ((n->>'parent')::uuid=any(task_ids)))
  or exists(select from jsonb_array_elements(n->'links') l where not ((l->>'from')::uuid=any(leaves)))
 ) then raise exception 'Unrecognised task, location or dependency';end if;
 if exists(with resources as (select r::uuid as id from jsonb_array_elements(body->'nodes') n cross join lateral jsonb_array_elements_text(n->'resources') r
   union select (c->>'resource')::uuid from jsonb_array_elements(body->'calendars') c)
   select from resources r where not exists(select from public.site_equipment e where e.project_id=pid and e.id=r.id)
    and not exists(select from public.workers w where w.project_id=pid and w.id=r.id)) then raise exception 'Unrecognised project resource';end if;
 if exists(select from public.execution_events e where e.project_id=pid and e.activity is not null and not (e.activity=any(leaves)))
  or exists(select from public.execution_plans p cross join lateral jsonb_array_elements(p.programme->'nodes') n
    where p.project_id=pid and p.revision=rev and exists(select from public.execution_events e where e.project_id=pid and e.activity=(n->>'id')::uuid)
    and units->>(n->>'id') is distinct from n->>'unit') then raise exception 'Recorded activities and their units must be preserved';end if;
 insert into public.execution_plans(company_id,project_id,revision,programme,planned_finish) values(cid,pid,rev+1,body,finish);
 return rev+1;
end $$;

create function public.record_execution(cid uuid,pid uuid,expected int,entry jsonb) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare kind_in text:=entry->>'kind';eid uuid:=(entry->>'id')::uuid; task uuid:=(entry->>'activity')::uuid;
 res uuid:=(entry->>'resource')::uuid; ref uuid:=(entry->>'related')::uuid;
 local_now timestamp; today date; workday date; p public.execution_plans; previous text; last_task uuid;
 manager boolean:=public.has_permission(cid,pid,'projects.manage'); site boolean:=public.has_permission(cid,pid,'sitereports.submit');
 v numeric:=(entry->>'qty')::numeric; memo text:=trim(coalesce(entry->>'note','')); w jsonb:=entry->'windows';
begin
 if not public.has_permission(cid,pid,'projects.view') or kind_in is null or eid is null then raise exception 'Access denied';end if;
 if kind_in in ('in','out') then
   if not public.has_permission(cid,pid,'labour.manage') then raise exception 'Labour permission required';end if;
 elsif kind_in in ('freeze','plan','recovery') then
   if not manager then raise exception 'Project manager required';end if;
 elsif not (manager or site) then raise exception 'Site permission required';end if;
 perform 1 from public.projects where id=pid and company_id=cid and status<>'completed' for update;
 if not found then raise exception 'Project closed or unavailable';end if;
 if exists(select from public.execution_events where id=eid and project_id=pid and actor=auth.uid()) then return eid;end if;
 local_now:=clock_timestamp() at time zone 'Asia/Kolkata';today:=local_now::date;
 workday:=coalesce((entry->>'day')::date,today);
 select * into p from public.execution_plans where project_id=pid order by revision desc limit 1;
 if p.revision is null or p.revision is distinct from expected then raise exception 'Reload the latest execution revision';end if;
 if task is not null and not exists(select from jsonb_array_elements(p.programme->'nodes') n where n->>'id'=task::text and n->>'group'='false')
  then raise exception 'Invalid activity';end if;
 if kind_in in ('start','pause','resume','complete','output','plan','ready','delay') and task is null then raise exception 'Activity required';end if;
 if kind_in not in ('plan','freeze','ready') and workday<>today then raise exception 'Live entries use the current IST day';end if;
 if kind_in not in ('in','out','on','off','idle','run') and res is not null then raise exception 'Unexpected resource';end if;
 if kind_in in ('start','pause','resume','complete','output') then
  select kind into previous from public.execution_events where project_id=pid and activity=task and kind in ('start','pause','resume','complete') order by sequence_no desc limit 1;
  if ((kind_in='start' and previous is null) or (kind_in='resume' and previous='pause') or
    (kind_in in ('pause','output','complete') and previous in ('start','resume')) or (kind_in='complete' and previous='pause')) is not true
    then raise exception 'Invalid activity transition';end if;
  if kind_in='output' and v is null then raise exception 'Report a positive quantity';end if;
  if kind_in='pause' and length(memo)<2 then raise exception 'Explain the stoppage';end if;
 elsif kind_in in ('in','out','on','off','idle','run') then
  if kind_in in ('in','out') then
    if not exists(select from public.workers where id=res and project_id=pid) then raise exception 'Unknown worker';end if;
  elsif not exists(select from public.site_equipment where id=res and project_id=pid and (available or kind_in in ('off','idle'))) then raise exception 'Equipment unavailable';end if;
  select kind,activity into previous,last_task from public.execution_events where project_id=pid and resource=res order by sequence_no desc limit 1;
  if ((kind_in='in' and (previous is null or previous='out')) or (kind_in='out' and previous='in') or
   (kind_in='on' and (previous is null or previous='off')) or (kind_in in ('idle','off') and previous in ('on','run'))
   or (kind_in in ('run','off') and previous='idle')) is not true then raise exception 'Invalid resource transition';end if;
  if kind_in not in ('in','on') then task:=last_task;end if;
 elsif kind_in in ('plan','freeze','ready') then
  if workday>today+730 or (kind_in<>'freeze' and workday<today) then raise exception 'Invalid planning day';end if;
  if kind_in='freeze' then
   if workday<>date_trunc('week',workday)::date or workday+6<today or
      not exists(select from public.execution_events where project_id=pid and day between workday and workday+6 and kind='plan')
      then raise exception 'Choose a current or future Monday with commitments';end if;
  elsif kind_in='plan' then
   if exists(select from public.execution_events where project_id=pid and day=date_trunc('week',workday)::date and kind='freeze')
     then raise exception 'Weekly commitments are frozen';end if;
   if v is null or jsonb_typeof(w) is distinct from 'array' or jsonb_array_length(w) not between 1 and 100
    or exists(select from jsonb_array_elements(w) a where jsonb_array_length(a)<>2 or (a->>0) is null or (a->>1) is null or (a->>0)::int<0 or (a->>1)::int>1440 or (a->>0)::int >= (a->>1)::int)
    or exists(select from (select (a->>0)::int first_min,lag((a->>1)::int) over(order by idx) prev_end
       from jsonb_array_elements(w) with ordinality x(a,idx)) seq where first_min<prev_end)
    then raise exception 'Invalid work windows or target';end if;
   if ref is not null and (exists(select from public.execution_events where project_id=pid and activity=task and kind='plan' and day=workday)
     or not exists(select from public.execution_targets t where t.id=ref and t.activity=task and t.project_id=pid
         and t.day<today and t.qty-t.done=v)) then raise exception 'Invalid carry-forward. Check the remaining amount and destination.'; end if;
  elsif memo='' then raise exception 'Record readiness';end if;
 elsif kind_in in ('handover','constraint','delay','meeting','action','recovery','resolve') then
  if length(memo)<2 then raise exception 'Include details';end if;
  if kind_in='resolve' and not exists(select from public.execution_events where project_id=pid and id=ref and kind in ('action','constraint','recovery'))
   then raise exception 'Action not found';end if;
  if kind_in in ('action','constraint','recovery') and (nullif(trim(entry->>'responsible'),'') is null or (entry->>'due')::date is null) then raise exception 'Assign an owner and deadline';end if;
 else raise exception 'Unknown event';end if;
 if ref is not null and not exists(select from public.execution_events where project_id=pid and id=ref) then raise exception 'Missing related record';end if;
 insert into public.execution_events(id,company_id,project_id,revision,kind,activity,resource,day,qty,note,reason,responsible,due,related,windows)
 values(eid,cid,pid,p.revision,kind_in,task,res,workday,v,memo,coalesce(entry->>'reason',''),coalesce(entry->>'responsible',''),(entry->>'due')::date,ref,case when kind_in='plan' then w end);
 return eid;
end $$;


-- The last saved target per activity and day becomes immutable when that Monday is frozen.
create view public.execution_targets with(security_invoker=true) as
 with targets as (
  select distinct on(project_id,activity,day) id,company_id,project_id,activity,day,qty,windows
  from public.execution_events where kind='plan' order by project_id,activity,day,sequence_no desc
 )
 select t.*,coalesce((select sum(e.qty) from public.execution_events e where e.project_id=t.project_id and e.day=t.day
   and e.activity=t.activity and e.kind='output'),0) as done,
 exists(select from public.execution_events f where f.project_id=t.project_id and f.kind='freeze'
  and f.day=date_trunc('week',t.day)::date) as locked from targets t;
revoke all on public.execution_targets from public,anon,authenticated;
grant select on public.execution_targets to authenticated;

create function public.execution_watch() returns int language plpgsql security definer set search_path=pg_catalog,public as $$
declare t record; local_now timestamp:=clock_timestamp() at time zone 'Asia/Kolkata'; mm int; n int:=0;
begin
 mm:=extract(hour from local_now)::int*60+extract(minute from local_now)::int;
 for t in select a.*,p.code,stats.elapsed,stats.minutes from public.execution_targets a join public.projects p on p.id=a.project_id
  cross join lateral (select sum(greatest(0,least(mm,(w->>1)::int)-(w->>0)::int)) elapsed,
   sum((w->>1)::int-(w->>0)::int) minutes from jsonb_array_elements(a.windows) w) stats
  where a.day=local_now::date and p.status='active' and stats.minutes>0 and stats.elapsed>=least(60,stats.minutes)
  and a.done*stats.minutes < 0.9*a.qty*stats.elapsed
 loop
  insert into public.execution_alerts(company_id,project_id,commitment,day) values(t.company_id,t.project_id,t.id,t.day)
  on conflict do nothing;
  if not found then continue;end if;
  n:=n+1;
  insert into public.notifications(company_id,user_id,title,body,link)
   select m.company_id,m.user_id,t.code||' · Intraday delay',
    'Output is below 90% of expected pace. Check the live board for the affected work and recovery needs.',
    '/projects/'||t.project_id||'/control?tab=live'
   from public.memberships m where m.company_id=t.company_id and m.status='active' and
   (exists(select from public.role_permissions rp where rp.role_id=m.role_id and rp.permission_key in ('projects.manage','sitereports.submit'))
    or exists(select from public.project_members pm join public.role_permissions rp on rp.role_id=pm.role_id
      where pm.project_id=t.project_id and pm.user_id=m.user_id and rp.permission_key in ('projects.manage','sitereports.submit')));
 end loop;
 return n;
end $$;

create function public.close_execution_day() returns int language plpgsql security definer set search_path=pg_catalog,public as $$
declare d date:=(now() at time zone 'Asia/Kolkata')::date-1; n int;
begin
 insert into public.execution_snapshots(company_id,project_id,day,revision,progress,completed,total,frozen,delivered,official)
 select p.company_id,p.id,d,ep.revision,p.progress_pct,
  (select count(distinct e.activity) from public.execution_events e where e.project_id=p.id and e.kind='complete' and e.day<=d),
  (select count(*) from jsonb_array_elements(ep.programme->'nodes') x where x->>'group'='false'),
  (select count(*) from public.execution_targets t where t.project_id=p.id and t.locked and t.day=d),
  (select count(*) from public.execution_targets t where t.project_id=p.id and t.locked and t.day=d and t.done>=t.qty),
  coalesce((select jsonb_object_agg(t.id,t.progress_pct) from public.project_tasks t where t.project_id=p.id),'{}'::jsonb)
 from public.projects p cross join lateral (select * from public.execution_plans r where r.project_id=p.id
  and (r.published_at at time zone 'Asia/Kolkata')::date<=d order by revision desc limit 1) ep
 where p.status in ('active','on_hold','planning') or (p.status='completed' and not exists(select from public.execution_snapshots h where h.project_id=p.id and h.progress=100))
 on conflict do nothing;
 get diagnostics n=row_count;return n;
end $$;

create function public.execution_portfolio(cid uuid) returns jsonb language sql stable security invoker set search_path=pg_catalog,public as $$
 with d as(select (now() at time zone 'Asia/Kolkata')::date as today),
 rev as(select distinct on(project_id) project_id,revision,planned_finish from public.execution_plans where company_id=cid order by project_id,revision desc),
 latest as(select distinct on(project_id,activity) project_id,activity,kind from public.execution_events
 where company_id=cid and kind in ('start','pause','resume','complete') order by project_id,activity,sequence_no desc),
 states as(select project_id,count(*) filter(where kind in ('start','resume')) running,count(*) filter(where kind='pause') paused from latest group by project_id),
 targets as(select project_id,count(*) filter(where day=today) planned,count(*) filter(where day=today and done>=qty) achieved,
  count(*) filter(where locked and day<today) committed,count(*) filter(where locked and day<today and done>=qty) met
  from public.execution_targets,d where company_id=cid and day between today-7 and today group by project_id)
 select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from (select * from rev left join states using(project_id) left join targets using(project_id)) r
$$;
revoke all on function public.execution_portfolio(uuid),public.execution_watch(),public.close_execution_day(),public.publish_execution(uuid,uuid,int,jsonb,timestamp),public.record_execution(uuid,uuid,int,jsonb)
from public,anon,authenticated;
grant execute on function public.execution_portfolio(uuid),public.publish_execution(uuid,uuid,int,jsonb,timestamp),public.record_execution(uuid,uuid,int,jsonb) to authenticated;
do $jobs$
begin
 if exists(select from pg_extension where extname='pg_cron') then
  perform cron.schedule('rajbuild-intraday','*/15 * * * *','select public.execution_watch()');
  perform cron.schedule('rajbuild-site-close','31 18 * * *','select public.close_execution_day()');
 end if;
end $jobs$;
