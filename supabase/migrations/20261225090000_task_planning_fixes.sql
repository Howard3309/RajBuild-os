-- Parent dates follow subtasks, planning needs projects.manage, completion follows
-- dependency order, and proposals record shift or compress.
alter table public.task_schedule_proposals
  add column mode text not null default 'shift' check (mode in ('shift','compress'));

drop policy project_tasks_insert on public.project_tasks;
create policy project_tasks_insert on public.project_tasks for insert to authenticated
  with check (
    public.has_permission(company_id, project_id, 'projects.manage')
    and created_by = auth.uid()
    and exists (
      select 1 from public.memberships m
      where m.company_id = project_tasks.company_id
        and m.user_id = project_tasks.owner_user_id and m.status = 'active'
    )
  );
drop policy task_dependencies_insert on public.task_dependencies;
create policy task_dependencies_insert on public.task_dependencies for insert to authenticated
  with check (public.has_permission(company_id, project_id, 'projects.manage') and created_by = auth.uid());
drop policy task_dependencies_delete on public.task_dependencies;
create policy task_dependencies_delete on public.task_dependencies for delete to authenticated
  using (public.has_permission(company_id, project_id, 'projects.manage'));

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
      where parent_id in (a.id, b.id) and b.start_date <= a.end_date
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
    where d.task_id in (task.id, task.parent_task_id) and before.status <> 'completed'
  ) then
    raise exception 'Finish the earlier tasks first';
  end if;
  update public.project_tasks set title = trim(p_title), description = nullif(trim(p_description), ''),
    owner_user_id = p_owner_user_id, status = p_status, progress_pct = p_progress
  where id = p_task_id;
end $$;

create or replace function public.guard_task_schedule_proposal() returns trigger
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
      and c.new_start <= c.new_end
      and not exists (select 1 from public.project_tasks k where k.parent_task_id = t.id))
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
        and dependent.status in ('planned','blocked')
        and dependent.start_date <= predecessor.end_date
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

-- Bring existing parent dates in line with their subtasks.
update public.project_tasks p set start_date = c.first_start, end_date = c.last_end
from (select parent_task_id, min(start_date) first_start, max(end_date) last_end
      from public.project_tasks where parent_task_id is not null group by parent_task_id) c
where p.id = c.parent_task_id;

notify pgrst, 'reload schema';
