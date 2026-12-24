create table public.project_tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  parent_task_id uuid,
  title text not null check (char_length(title) between 2 and 160),
  description text,
  owner_user_id uuid not null,
  start_date date not null,
  end_date date not null,
  status text not null default 'planned'
    check (status in ('planned','in_progress','completed','blocked')),
  progress_pct smallint not null default 0 check (progress_pct between 0 and 100),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (start_date <= end_date),
  check ((status = 'planned' and progress_pct = 0)
      or (status = 'completed' and progress_pct = 100)
      or (status in ('in_progress','blocked') and progress_pct < 100)),
  unique (id, project_id, company_id),
  foreign key (project_id, company_id) references public.projects(id, company_id) on delete cascade,
  foreign key (parent_task_id, project_id, company_id)
    references public.project_tasks(id, project_id, company_id) on delete cascade,
  foreign key (company_id, owner_user_id)
    references public.memberships(company_id, user_id) on delete restrict
);
create index project_tasks_project_dates on public.project_tasks(company_id, project_id, start_date, end_date);
create index project_tasks_parent on public.project_tasks(parent_task_id) where parent_task_id is not null;

create table public.task_dependencies (
  company_id uuid not null,
  project_id uuid not null,
  task_id uuid not null,
  depends_on_task_id uuid not null,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  primary key (task_id, depends_on_task_id),
  check (task_id <> depends_on_task_id),
  foreign key (task_id, project_id, company_id)
    references public.project_tasks(id, project_id, company_id) on delete cascade,
  foreign key (depends_on_task_id, project_id, company_id)
    references public.project_tasks(id, project_id, company_id) on delete cascade
);
create index task_dependencies_predecessor on public.task_dependencies(depends_on_task_id);

create table public.task_schedule_proposals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  project_id uuid not null,
  submitted_by uuid not null references auth.users(id),
  source_task_id uuid not null,
  proposed_finish date not null,
  reason text not null check (char_length(reason) between 4 and 500),
  changes jsonb not null check (jsonb_typeof(changes) = 'array' and jsonb_array_length(changes) > 0),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  decision_notes text,
  created_at timestamptz not null default now(),
  foreign key (project_id, company_id) references public.projects(id, company_id) on delete cascade,
  foreign key (source_task_id, project_id, company_id)
    references public.project_tasks(id, project_id, company_id) on delete cascade,
  check ((status = 'pending' and decided_by is null and decided_at is null)
      or (status <> 'pending' and decided_by is not null and decided_at is not null))
);
create index task_schedule_proposals_project on public.task_schedule_proposals(company_id, project_id, created_at desc);
create unique index task_schedule_one_pending_source
  on public.task_schedule_proposals(project_id, source_task_id) where status = 'pending';

create function public.can_submit_schedule_proposal(p_company_id uuid, p_project_id uuid)
returns boolean
language sql stable security definer set search_path = pg_catalog, public as $$
  select
    public.has_permission(p_company_id, p_project_id, 'projects.manage')
    and (
      exists (
        select 1 from public.memberships m join public.roles r on r.id = m.role_id
        where m.company_id = p_company_id and m.user_id = auth.uid()
          and m.status = 'active' and r.key = 'project_manager'
      )
      or exists (
        select 1 from public.project_members pm join public.roles r on r.id = pm.role_id
        where pm.company_id = p_company_id and pm.project_id = p_project_id
          and pm.user_id = auth.uid() and r.key = 'project_manager'
      )
    )
    and not exists (
      select 1 from public.memberships m
      where m.company_id = p_company_id and m.user_id = auth.uid()
        and m.status = 'active' and public.role_is_owner(m.role_id)
    )
$$;
revoke all on function public.can_submit_schedule_proposal(uuid,uuid) from public, anon;
grant execute on function public.can_submit_schedule_proposal(uuid,uuid) to authenticated;

alter table public.project_tasks enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.task_schedule_proposals enable row level security;

revoke all on public.project_tasks, public.task_dependencies, public.task_schedule_proposals
  from public, anon, authenticated;
grant select, insert on public.project_tasks to authenticated;
grant select, insert, delete on public.task_dependencies to authenticated;
grant select, insert on public.task_schedule_proposals to authenticated;

create policy project_tasks_select on public.project_tasks for select to authenticated
  using (public.has_permission(company_id, project_id, 'projects.view'));
create policy project_tasks_insert on public.project_tasks for insert to authenticated
  with check (
    public.has_permission(company_id, project_id, 'tasks.manage')
    and created_by = auth.uid()
    and exists (
      select 1 from public.memberships m
      where m.company_id = project_tasks.company_id
        and m.user_id = project_tasks.owner_user_id
        and m.status = 'active'
    )
    and (parent_task_id is null or exists (
      select 1 from public.project_tasks p
      where p.id = project_tasks.parent_task_id and p.project_id = project_tasks.project_id
        and p.company_id = project_tasks.company_id and p.parent_task_id is null
    ))
  );

create policy task_dependencies_select on public.task_dependencies for select to authenticated
  using (public.has_permission(company_id, project_id, 'projects.view'));
create policy task_dependencies_insert on public.task_dependencies for insert to authenticated
  with check (
    public.has_permission(company_id, project_id, 'tasks.manage')
    and created_by = auth.uid()
  );
create policy task_dependencies_delete on public.task_dependencies for delete to authenticated
  using (public.has_permission(company_id, project_id, 'tasks.manage'));

create policy task_schedule_proposals_select on public.task_schedule_proposals for select to authenticated
  using (public.has_permission(company_id, project_id, 'projects.view'));
create policy task_schedule_proposals_insert on public.task_schedule_proposals for insert to authenticated
  with check (
    public.can_submit_schedule_proposal(company_id, project_id)
    and submitted_by = auth.uid()
    and status = 'pending'
    and decided_by is null
    and decided_at is null
  );

create function public.guard_task_schedule_proposal() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  item_count integer;
  distinct_count integer;
  source_count integer;
  current_count integer;
begin
  if jsonb_typeof(new.changes) <> 'array' or jsonb_array_length(new.changes) = 0 then
    raise exception 'Schedule proposal has no changes';
  end if;
  select count(*), count(distinct c.task_id),
    count(*) filter (where c.task_id = new.source_task_id and c.new_start = c.old_start
      and c.new_end = new.proposed_finish and c.new_end <> c.old_end),
    count(*) filter (where t.id is not null and t.start_date = c.old_start and t.end_date = c.old_end
      and c.new_start <= c.new_end)
  into item_count, distinct_count, source_count, current_count
  from jsonb_to_recordset(new.changes) as c(
    task_id uuid, old_start date, old_end date, new_start date, new_end date
  )
  left join public.project_tasks t
    on t.id = c.task_id and t.project_id = new.project_id and t.company_id = new.company_id;
  if item_count <> jsonb_array_length(new.changes) or item_count <> distinct_count
     or source_count <> 1 or current_count <> item_count then
    raise exception 'Schedule proposal does not match the current task dates';
  end if;
  return new;
end $$;
revoke all on function public.guard_task_schedule_proposal() from public, anon, authenticated;
create trigger guard_task_schedule_proposal before insert on public.task_schedule_proposals
  for each row execute function public.guard_task_schedule_proposal();

create function public.guard_project_task() returns trigger
language plpgsql set search_path = pg_catalog, public as $$
begin
  if tg_op = 'UPDATE' and current_user = 'authenticated' and (
    new.start_date is distinct from old.start_date or new.end_date is distinct from old.end_date
  ) then
    raise exception 'Task dates require an approved schedule proposal';
  end if;
  if tg_op = 'INSERT' or new.parent_task_id is distinct from old.parent_task_id then
    if new.parent_task_id is not null and exists (
      select 1 from public.project_tasks p
      where p.id = new.parent_task_id and p.project_id = new.project_id
        and p.company_id = new.company_id and p.parent_task_id is not null
    ) then
      raise exception 'Subtasks cannot have subtasks';
    end if;
    if new.parent_task_id is not null and exists (
      select 1 from public.project_tasks c
      where c.parent_task_id = new.id and c.project_id = new.project_id
        and c.company_id = new.company_id
    ) then
      raise exception 'A task with subtasks cannot become a subtask';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.guard_project_task() from public, anon, authenticated;
create trigger guard_project_task before insert or update on public.project_tasks
  for each row execute function public.guard_project_task();

create function public.rollup_project_task() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare parent_id uuid;
begin
  parent_id := coalesce(new.parent_task_id, old.parent_task_id);
  if parent_id is not null then
    update public.project_tasks p
    set progress_pct = totals.progress,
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
        count(*) filter (where t.status = 'blocked')::integer as blocked_count,
        count(*) filter (where t.status = 'completed')::integer as completed_count,
        count(*) filter (where t.status = 'planned')::integer as planned_count,
        round(sum(t.progress_pct::numeric * (t.end_date - t.start_date + 1)) /
          nullif(sum(t.end_date - t.start_date + 1), 0))::smallint as progress
      from public.project_tasks t
      where t.parent_task_id = parent_id
    ) totals
    where p.id = parent_id and totals.child_count > 0;
  end if;
  return coalesce(new, old);
end $$;
revoke all on function public.rollup_project_task() from public, anon, authenticated;
create trigger rollup_project_task after insert or update or delete on public.project_tasks
  for each row execute function public.rollup_project_task();

create function public.guard_task_dependency() returns trigger
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  predecessor_end date;
  dependent_start date;
begin
  perform 1 from public.projects
  where id = new.project_id and company_id = new.company_id for update;
  if not found then raise exception 'Project is unavailable'; end if;
  if exists (
    with recursive upstream(id) as (
      select new.depends_on_task_id
      union
      select d.depends_on_task_id
      from public.task_dependencies d join upstream u on d.task_id = u.id
      where d.project_id = new.project_id and d.company_id = new.company_id
    )
    select 1 from upstream where id = new.task_id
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
  if dependent_start <= predecessor_end then
    raise exception 'Dependent task must start after its predecessor finishes';
  end if;
  return new;
end $$;
revoke all on function public.guard_task_dependency() from public, anon, authenticated;
create trigger guard_task_dependency before insert or update on public.task_dependencies
  for each row execute function public.guard_task_dependency();

create function public.update_project_task(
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
  update public.project_tasks set title = trim(p_title), description = nullif(trim(p_description), ''),
    owner_user_id = p_owner_user_id, status = p_status, progress_pct = p_progress
  where id = p_task_id;
end $$;
revoke all on function public.update_project_task(uuid,uuid,uuid,text,text,uuid,text,smallint) from public, anon;
grant execute on function public.update_project_task(uuid,uuid,uuid,text,text,uuid,text,smallint) to authenticated;

create function public.decide_task_schedule_proposal(p_proposal_id uuid, p_decision text, p_notes text default null)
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
    if exists (
      select 1 from public.task_dependencies d
      join public.project_tasks predecessor on predecessor.id = d.depends_on_task_id
      join public.project_tasks dependent on dependent.id = d.task_id
      where d.project_id = proposal.project_id and d.company_id = proposal.company_id
        and coalesce((
          select c.new_end from jsonb_to_recordset(proposal.changes) as c(
            task_id uuid, old_start date, old_end date, new_start date, new_end date
          ) where c.task_id = predecessor.id
        ), predecessor.end_date) >= coalesce((
          select c.new_start from jsonb_to_recordset(proposal.changes) as c(
            task_id uuid, old_start date, old_end date, new_start date, new_end date
          ) where c.task_id = dependent.id
        ), dependent.start_date)
    ) then
      raise exception 'Proposed dates violate a task dependency';
    end if;
    update public.project_tasks t
    set start_date = c.new_start, end_date = c.new_end, updated_at = now()
    from jsonb_to_recordset(proposal.changes) as c(
      task_id uuid, old_start date, old_end date, new_start date, new_end date
    )
    where t.id = c.task_id and t.project_id = proposal.project_id and t.company_id = proposal.company_id;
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
revoke all on function public.decide_task_schedule_proposal(uuid,text,text) from public, anon;
grant execute on function public.decide_task_schedule_proposal(uuid,text,text) to authenticated;

create trigger audit_project_tasks after insert or update or delete on public.project_tasks
  for each row execute function public.audit_row();
create trigger audit_task_dependencies after insert or update or delete on public.task_dependencies
  for each row execute function public.audit_row();
create trigger audit_task_schedule_proposals after insert or update or delete on public.task_schedule_proposals
  for each row execute function public.audit_row();

notify pgrst, 'reload schema';
