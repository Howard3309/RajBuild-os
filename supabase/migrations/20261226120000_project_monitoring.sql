-- Project monitoring. Calendar days are ISO weekdays (Monday = 1).
alter table public.project_tasks add column actual_start date, add column actual_finish date,
  add check(actual_finish is null or (actual_start is not null and actual_finish>=actual_start and status='completed'));
alter table public.task_dependencies add column link_type text not null default 'FS' check(link_type in ('FS','FF','SS','SF')),
  add column lag_days integer not null default 0 check(lag_days between 0 and 365);

create table public.schedule_calendars(
  company_id uuid not null, project_id uuid primary key,
  weekdays int[] not null check(cardinality(weekdays) between 1 and 7 and weekdays <@ array[1,2,3,4,5,6,7]),
  holidays date[] not null check(cardinality(holidays)<=366),
  foreign key(project_id,company_id) references public.projects(id,company_id) on delete cascade
);
create table public.schedule_baselines(
  company_id uuid not null, project_id uuid not null, version integer not null,
  label text not null, captured_at timestamptz not null default clock_timestamp(),
  captured_by uuid not null references auth.users(id), target_date date,
  tasks jsonb not null, links jsonb not null, calendar jsonb not null,
  primary key(project_id,version),
  foreign key(project_id,company_id) references public.projects(id,company_id)
);
create table public.task_observations(
  company_id uuid not null, project_id uuid not null, task_id uuid not null,
  id bigint generated always as identity primary key,
  observed_at timestamptz not null default clock_timestamp(),
  progress_pct smallint not null, recorded_by uuid,
  foreign key(project_id,company_id) references public.projects(id,company_id) on delete cascade
);
create index observation_history on public.task_observations(company_id,project_id,id);
do $$
declare rel text;
begin
  foreach rel in array array['schedule_calendars','schedule_baselines','task_observations'] loop
    execute format('alter table public.%I enable row level security',rel);
    execute format('revoke all on public.%I from public,anon,authenticated',rel);
    execute format('grant select on public.%I to authenticated',rel);
    execute format('create policy monitoring_read on public.%I for select to authenticated using(public.has_permission(company_id,project_id,''projects.view''))',rel);
  end loop;
end $$;
create function public.keep_baseline() returns trigger language plpgsql set search_path=pg_catalog as $$
begin raise exception 'Schedule baselines are immutable'; end $$;
create trigger immutable_baseline before update or delete on public.schedule_baselines for each row execute function public.keep_baseline();

create function public.freeze_schedule(cid uuid,pid uuid,title text) returns integer
language plpgsql security definer set search_path=pg_catalog as $$
declare v int; target date; snapshot jsonb;
begin
  if not public.is_owner_of(cid) then raise exception 'Only a company owner may freeze a baseline'; end if;
  select target_end_date into target from public.projects where id=pid and company_id=cid for update;
  if not found or title is null or length(trim(title)) not between 1 and 100 then raise exception 'Invalid project or baseline label'; end if;
  select coalesce(max(version),0)+1 into v from public.schedule_baselines where project_id=pid;
  select jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'start_date',start_date,'end_date',end_date,
    'parent_task_id',parent_task_id,'progress_pct',progress_pct,'owner_user_id',owner_user_id,'milestone_id',milestone_id)
    order by start_date,id) into snapshot from public.project_tasks t where project_id=pid;
  if snapshot is null then raise exception 'Add tasks before freezing a baseline'; end if;
  insert into public.schedule_baselines(company_id,project_id,version,label,captured_by,target_date,tasks,links,calendar)
  values(cid,pid,v,trim(title),auth.uid(),target,snapshot,
    coalesce((select jsonb_agg(to_jsonb(d)) from public.task_dependencies d where project_id=pid),'[]'),
    coalesce((select to_jsonb(c) from public.schedule_calendars c where project_id=pid),'{"weekdays":[1,2,3,4,5,6,7],"holidays":[]}'));
  return v;
end $$;

create function public.capture_actuals() returns trigger language plpgsql set search_path=pg_catalog as $$
declare today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
  if tg_op='INSERT' then new.actual_start:=null; new.actual_finish:=null; end if;
  if tg_op='INSERT' or new.status<>old.status or new.progress_pct<>old.progress_pct then
    if new.status='planned' then new.actual_start:=null;
    elsif new.status in ('in_progress','completed') or new.progress_pct>0 then
      if tg_op='INSERT' or old.status='planned' or (old.status='blocked' and old.progress_pct=0) then
        new.actual_start:=coalesce(new.actual_start,today);
      end if;
    end if;
    if new.status<>'completed' then new.actual_finish:=null;
    elsif new.actual_start is not null then new.actual_finish:=coalesce(new.actual_finish,today);
    end if;
  end if;
  return new;
end $$;
create trigger capture_actuals before insert or update on public.project_tasks for each row execute function public.capture_actuals();
create function public.observe_task() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
  if tg_op='INSERT' or old.progress_pct<>new.progress_pct then
    insert into public.task_observations(company_id,project_id,task_id,progress_pct,recorded_by)
    values(new.company_id,new.project_id,new.id,new.progress_pct,auth.uid());
  end if;
  return new;
end $$;
create trigger observe_task after insert or update on public.project_tasks for each row execute function public.observe_task();
create function public.record_actuals(cid uuid,pid uuid,tid uuid,started date,finished date) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare t public.project_tasks; today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.has_permission(cid,pid,'projects.manage') then raise exception 'Manager required'; end if;
  select * into t from public.project_tasks where project_id=pid and company_id=cid and id=tid for update;
  if not found or t.status='planned' or started is null or started>today or finished>today
    or finished<started or (t.status='completed')<>(finished is not null)
    or exists(select from public.project_tasks where parent_task_id=tid)
  then raise exception 'Actual dates must match task status and cannot be in the future'; end if;
  update public.project_tasks set actual_start=started,actual_finish=finished where id=tid;
end $$;

create function public.link_valid(pid uuid,kind text,lag int,a date,af date,b date,bf date)
returns boolean language plpgsql stable security definer set search_path=pg_catalog as $$
declare anchor date:=case when left(kind,1)='F' then af else a end;
  dest date:=case when right(kind,1)='F' then bf else b end;
  n int:=lag+case when kind='FS' then 1 else 0 end; days int[]; offdays date[];
begin
  if n=0 then return dest>=anchor; end if;
  if dest<anchor+n then return false; end if;
  select weekdays,holidays into days,offdays from public.schedule_calendars where project_id=pid;
  if not found then return true; end if;
  while n>0 and anchor<dest loop
    anchor:=anchor+1;
    if extract(isodow from anchor)::int=any(days) and not anchor=any(offdays) then n:=n-1; end if;
  end loop;
  return n=0;
end $$;
-- Dependencies on summary tasks apply to every child. The most restrictive
-- predecessor and successor endpoints define the bound for the whole group.
create function public.link_group_valid(pid uuid,kind text,lag int,src uuid,dst uuid)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
  select public.link_valid(pid,kind,lag,
    coalesce((select max(start_date) from public.project_tasks where parent_task_id=src),a.start_date),
    a.end_date,b.start_date,
    coalesce((select min(end_date) from public.project_tasks where parent_task_id=dst),b.end_date))
  from public.project_tasks a,public.project_tasks b where a.id=src and b.id=dst
$$;
revoke execute on function public.link_group_valid(uuid,text,int,uuid,uuid) from public,anon,authenticated;
create function public.set_work_calendar(cid uuid,pid uuid,days int[],offdays date[]) returns void
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if not public.has_permission(cid,pid,'projects.manage') then raise exception 'Manager required'; end if;
  perform 1 from public.projects where id=pid and company_id=cid for update;
  if not found or array_position(offdays,null) is not null or array_position(days,null) is not null then raise exception 'Invalid calendar'; end if;
  insert into public.schedule_calendars values(cid,pid,days,offdays)
    on conflict(project_id) do update set weekdays=excluded.weekdays, holidays=excluded.holidays;
  if exists(select from public.task_dependencies d join public.project_tasks a on a.id=d.depends_on_task_id
    join public.project_tasks b on b.id=d.task_id where d.project_id=pid and
    not public.link_group_valid(pid,d.link_type,d.lag_days,a.id,b.id))
    then raise exception 'Calendar would break a dependency'; end if;
end $$;
revoke execute on function public.keep_baseline(),public.capture_actuals(),public.observe_task(),
 public.link_valid(uuid,text,int,date,date,date,date), public.freeze_schedule(uuid,uuid,text),
 public.record_actuals(uuid,uuid,uuid,date,date), public.set_work_calendar(uuid,uuid,int[],date[]) from public,anon,authenticated;
grant execute on function public.freeze_schedule(uuid,uuid,text),public.record_actuals(uuid,uuid,uuid,date,date),
 public.set_work_calendar(uuid,uuid,int[],date[]) to authenticated;
create or replace function public.guard_task_dependency() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  predecessor_end date;
  dependent_start date;
begin
  perform 1 from public.projects
  where id = new.project_id and company_id = new.company_id for update;
  if not found then raise exception 'Project is unavailable'; end if;
  if exists (
    with recursive endpoints as (
      select p.id,coalesce(c.id,p.id) as leaf from public.project_tasks p
      left join public.project_tasks c on c.parent_task_id=p.id
      where p.project_id=new.project_id
    ), upstream(id) as (
      select leaf from endpoints where id=new.depends_on_task_id
      union
      select src.leaf from upstream u join endpoints dst on dst.leaf=u.id
        join public.task_dependencies d on d.task_id=dst.id
        join endpoints src on src.id=d.depends_on_task_id
    )
    select 1 from upstream u join endpoints dst on u.id=dst.leaf where dst.id=new.task_id
  ) then
    raise exception 'Task dependency would create a cycle';
  end if;
  select end_date into predecessor_end from public.project_tasks
  where id = new.depends_on_task_id and project_id = new.project_id and company_id = new.company_id;
  select start_date into dependent_start from public.project_tasks
  where id = new.task_id and project_id = new.project_id and company_id = new.company_id;
  if predecessor_end is null or dependent_start is null then
    raise exception 'Dependency tasks are unavailable';
  end if;
  if exists(select 1 from public.project_tasks a,public.project_tasks b
    where a.id=new.depends_on_task_id and b.id=new.task_id and
    not public.link_group_valid(new.project_id,new.link_type,new.lag_days,a.id,b.id)) then
    if new.link_type<>'FS' or new.lag_days>0 then raise exception 'Dates violate the dependency type or lag'; end if;
    raise exception 'Dependent task must start after its predecessor finishes';
  end if;
  return new;
end $$;
create or replace function public.rollup_project_task() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare parent_id uuid;
begin
  parent_id := coalesce(new.parent_task_id, old.parent_task_id);
  if parent_id is not null then
    update public.project_tasks p
    set progress_pct = totals.progress,
        start_date = totals.first_start,
        end_date = totals.last_end,
        status = case
          when totals.blocked_count > 0 then 'blocked'
          when totals.completed_count = totals.child_count then 'completed'
          when totals.planned_count = totals.child_count then 'planned'
          else 'in_progress'
        end,
        updated_at = now()
    from (
      select
        count(*)::integer as child_count,
        min(t.start_date) as first_start,
        max(t.end_date) as last_end,
        count(*) filter (where t.status = 'blocked')::integer as blocked_count,
        count(*) filter (where t.status = 'completed')::integer as completed_count,
        count(*) filter (where t.status = 'planned')::integer as planned_count,
        round(sum(t.progress_pct::numeric * (t.end_date - t.start_date + 1)) /
          nullif(sum(t.end_date - t.start_date + 1), 0))::smallint as progress
      from public.project_tasks t
      where t.parent_task_id = parent_id
    ) totals
    where p.id = parent_id and totals.child_count > 0;
    if tg_op = 'INSERT' and exists (
      select 1 from public.task_dependencies d
      join public.project_tasks a on a.id = d.depends_on_task_id
      join public.project_tasks b on b.id = d.task_id
      where parent_id in (a.id, b.id) and not public.link_group_valid(d.project_id,d.link_type,d.lag_days,a.id,b.id)
    ) then
      raise exception 'Subtask dates would break a dependency';
    end if;
  end if;
  return coalesce(new, old);
end $$;
create or replace function public.update_project_task(
  p_company_id uuid,
  p_project_id uuid,
  p_task_id uuid,
  p_title text,
  p_description text,
  p_owner_user_id uuid,
  p_status text,
  p_progress smallint
) returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
declare task public.project_tasks;
begin
  select * into task from public.project_tasks
  where id = p_task_id and company_id = p_company_id and project_id = p_project_id for update;
  if not found or not public.has_permission(p_company_id, p_project_id, 'tasks.manage') then
    raise exception 'Task is unavailable';
  end if;
  if p_title is null or char_length(trim(p_title)) not between 2 and 160
     or p_description is not null and char_length(p_description) > 2000
     or p_status not in ('planned','in_progress','completed','blocked')
     or p_progress not between 0 and 100 then
    raise exception 'Invalid task details';
  end if;
  if (p_status = 'planned' and p_progress <> 0)
     or (p_status = 'completed' and p_progress <> 100)
     or (p_status in ('in_progress','blocked') and p_progress = 100) then
    raise exception 'Task status and progress do not match';
  end if;
  if not exists (
    select 1 from public.memberships
    where company_id = p_company_id and user_id = p_owner_user_id and status = 'active'
  ) then
    raise exception 'Task owner is not an active company member';
  end if;
  if exists (select 1 from public.project_tasks where parent_task_id = p_task_id)
     and (p_status <> task.status or p_progress <> task.progress_pct) then
    raise exception 'Parent progress and status roll up from subtasks';
  end if;
  if (trim(p_title) <> task.title or p_owner_user_id <> task.owner_user_id
      or nullif(trim(p_description), '') is distinct from task.description)
     and not public.has_permission(p_company_id, p_project_id, 'projects.manage') then
    raise exception 'Task is unavailable';
  end if;
  if p_status = 'completed' and task.status <> 'completed' and exists (
    select 1 from public.task_dependencies d
    join public.project_tasks before on before.id = d.depends_on_task_id
    where d.task_id in (task.id, task.parent_task_id) and ((d.link_type in ('FS','FF') and before.status <> 'completed') or (d.link_type in ('SS','SF') and before.status='planned'))
  ) then
    raise exception 'Finish the earlier tasks first';
  end if;
  update public.project_tasks set title = trim(p_title), description = nullif(trim(p_description), ''),
    owner_user_id = p_owner_user_id, status = p_status, progress_pct = p_progress
  where id = p_task_id;
end $$;
create or replace function public.decide_task_schedule_proposal(p_proposal_id uuid, p_decision text, p_notes text default null)
returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  proposal public.task_schedule_proposals;
  change_count integer;
  matched_count integer;
begin
  if p_decision is null or p_decision not in ('approved','rejected')
     or char_length(trim(coalesce(p_notes,''))) > 500 then
    raise exception 'Invalid schedule decision';
  end if;
  select * into proposal from public.task_schedule_proposals
  where id = p_proposal_id for update;
  if not found or not exists (
    select 1 from public.memberships m
    where m.company_id = proposal.company_id and m.user_id = auth.uid()
      and m.status = 'active' and public.role_is_owner(m.role_id)
  ) then
    raise exception 'Only a company owner can decide schedule proposals';
  end if;
  if proposal.status <> 'pending' then
    raise exception 'Schedule proposal is no longer pending';
  end if;

  if p_decision = 'approved' then
    perform 1 from public.projects
    where id = proposal.project_id and company_id = proposal.company_id for update;
    if not found then raise exception 'Project is unavailable'; end if;
    if jsonb_typeof(proposal.changes) <> 'array' or jsonb_array_length(proposal.changes) = 0 then
      raise exception 'Schedule proposal has no changes';
    end if;
    select count(*), count(distinct c.task_id)
    into change_count, matched_count
    from jsonb_to_recordset(proposal.changes) as c(
      task_id uuid, old_start date, old_end date, new_start date, new_end date
    )
    join public.project_tasks t
      on t.id = c.task_id and t.project_id = proposal.project_id and t.company_id = proposal.company_id
    where t.start_date = c.old_start and t.end_date = c.old_end
      and c.new_start <= c.new_end;
    if change_count <> jsonb_array_length(proposal.changes) or change_count <> matched_count then
      raise exception 'Task schedule changed after this proposal was submitted';
    end if;
    perform 1 from public.project_tasks t
    join jsonb_to_recordset(proposal.changes) as c(
      task_id uuid, old_start date, old_end date, new_start date, new_end date
    ) on c.task_id = t.id
    where t.project_id = proposal.project_id and t.company_id = proposal.company_id
    for update of t;
    update public.project_tasks t
    set start_date = c.new_start, end_date = c.new_end, updated_at = now()
    from jsonb_to_recordset(proposal.changes) as c(
      task_id uuid, old_start date, old_end date, new_start date, new_end date
    )
    where t.id = c.task_id and t.project_id = proposal.project_id and t.company_id = proposal.company_id;
    if exists (
      select 1 from public.task_dependencies d
      join public.project_tasks predecessor on predecessor.id = d.depends_on_task_id
      join public.project_tasks dependent on dependent.id = d.task_id
      where d.project_id = proposal.project_id and d.company_id = proposal.company_id
        and not public.link_group_valid(d.project_id,d.link_type,d.lag_days,predecessor.id,dependent.id)
    ) then
      raise exception 'Proposed dates violate a task dependency';
    end if;
  end if;

  update public.task_schedule_proposals
  set status = p_decision, decided_by = auth.uid(), decided_at = now(),
      decision_notes = nullif(trim(p_notes), '')
  where id = p_proposal_id;
  insert into public.audit_logs(company_id, actor_id, action, table_name, record_id, new_data)
  values (proposal.company_id, auth.uid(), 'schedule_' || p_decision,
    'task_schedule_proposals', proposal.id,
    jsonb_build_object('project_id', proposal.project_id, 'changes', proposal.changes, 'notes', nullif(trim(p_notes), '')));
end $$;
create or replace function public.correct_task_dates(p_task uuid,p_start date,p_end date) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare t public.project_tasks;
begin
  select * into t from public.project_tasks where id=p_task for update;
  if not found or not public.is_owner_of(t.company_id) then raise exception 'Only an owner can correct dates'; end if;
  perform 1 from public.projects where id=t.project_id for update;
  if exists (select 1 from public.project_tasks where parent_task_id=t.id) then
    raise exception 'Correct the subtasks instead';
  end if;
  if p_start is null or p_end is null or p_end<p_start then raise exception 'Invalid dates'; end if;
  update public.project_tasks set start_date=p_start,end_date=p_end where id=t.id;
  if exists (select 1 from public.task_dependencies d
    join public.project_tasks a on a.id=d.depends_on_task_id
    join public.project_tasks b on b.id=d.task_id
    where (a.id in (t.id,t.parent_task_id) or b.id in (t.id,t.parent_task_id)) and not public.link_group_valid(d.project_id,d.link_type,d.lag_days,a.id,b.id)
  ) then raise exception 'Those dates would break a dependency'; end if;
end $$;
