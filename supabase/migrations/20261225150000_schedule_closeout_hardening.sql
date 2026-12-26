-- Keep schedule approval independent, preserve task-derived progress and
-- require a fully complete project before close-out.

alter table public.task_schedule_proposals
  drop constraint task_schedule_proposals_status_check,
  add constraint task_schedule_proposals_status_check
    check (status in ('pending','approved','rejected','cancelled'));

create or replace function public.can_submit_schedule_proposal(p_company_id uuid, p_project_id uuid)
returns boolean
language sql stable security definer set search_path = pg_catalog as $$
  select public.has_permission(p_company_id,p_project_id,'projects.manage') and (
    exists (select 1 from public.memberships m join public.roles r on r.id=m.role_id
      where m.company_id=p_company_id and m.user_id=auth.uid() and m.status='active' and r.key='project_manager')
    or exists (select 1 from public.project_members pm join public.roles r on r.id=pm.role_id
      where pm.company_id=p_company_id and pm.project_id=p_project_id and pm.user_id=auth.uid()
        and r.key='project_manager')
  )
$$;

create function public.guard_task_schedule_decision() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
  if old.status <> 'pending' then
    raise exception 'Schedule proposal is no longer pending';
  end if;
  if new.decided_by is distinct from auth.uid() then
    raise exception 'Schedule decision actor is invalid';
  end if;

  if new.status in ('approved','rejected') then
    if new.submitted_by = auth.uid() then
      raise exception 'The submitter cannot decide their own schedule proposal';
    end if;
    if not public.is_owner_of(new.company_id) then
      raise exception 'Only a company owner can decide schedule proposals';
    end if;
  elsif new.status = 'cancelled' then
    if not public.has_permission(new.company_id,new.project_id,'projects.manage') then
      raise exception 'You cannot cancel this schedule proposal';
    end if;
  else
    raise exception 'Invalid schedule proposal status';
  end if;
  return new;
end $$;
revoke all on function public.guard_task_schedule_decision() from public,anon,authenticated;
create trigger guard_task_schedule_decision
  before update of status,decided_by,decided_at on public.task_schedule_proposals
  for each row execute function public.guard_task_schedule_decision();

create or replace function public.check_project_close() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if coalesce(public.task_progress(new.id),new.progress_pct) < 100 then
    raise exception 'Project progress must be 100 percent before completion';
  end if;
  if exists (select 1 from public.project_tasks where project_id=new.id and status<>'completed')
     or exists (select 1 from public.project_milestones where project_id=new.id and status<>'completed') then
    raise exception 'Finish all tasks and milestones before completing the project';
  end if;
  return new;
end $$;

create or replace function public.sync_from_tasks() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare pid uuid := coalesce(new.project_id,old.project_id); pct integer;
begin
  pct := public.task_progress(pid);
  if pct is null then
    update public.projects set progress_pct=0 where id=pid
      and not exists (select 1 from public.project_tasks where project_id=pid)
      and progress_pct<>0;
  else
    update public.projects set progress_pct=pct where id=pid and pct is distinct from progress_pct;
  end if;

  update public.project_milestones m set sort_order=m.sort_order
    where m.project_id=pid and m.id in (
      select new.milestone_id union select old.milestone_id
      union select p.milestone_id from public.project_tasks p
        where p.id in (new.parent_task_id,old.parent_task_id));
  return null;
end $$;

create or replace function public.delete_project_task(p_task uuid) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare t public.project_tasks; ids uuid[]; project_status text;
begin
  select * into t from public.project_tasks where id=p_task for update;
  if not found or not public.has_permission(t.company_id,t.project_id,'projects.manage') then
    raise exception 'Task is unavailable';
  end if;
  select status into project_status from public.projects where id=t.project_id and company_id=t.company_id;
  if project_status='completed' then raise exception 'Reopen the project before deleting tasks'; end if;
  select array_agg(id) into ids from public.project_tasks where id=t.id or parent_task_id=t.id;
  if not public.is_owner_of(t.company_id) and (
    exists (select 1 from public.project_tasks where id=any(ids) and status<>'planned')
    or exists (select 1 from public.task_schedule_proposals s, jsonb_array_elements(s.changes) c
      where s.project_id=t.project_id and s.status='approved' and (c->>'task_id')::uuid=any(ids))
  ) then
    raise exception 'Only an owner can delete started or rescheduled work';
  end if;
  update public.task_schedule_proposals s set status='cancelled',decided_by=auth.uid(),decided_at=now(),
    decision_notes='Cancelled because a task in this proposal was deleted'
  where s.project_id=t.project_id and s.status='pending' and exists (
    select 1 from jsonb_array_elements(s.changes) c where (c->>'task_id')::uuid=any(ids));
  delete from public.project_tasks where id=t.id;
end $$;

notify pgrst,'reload schema';
