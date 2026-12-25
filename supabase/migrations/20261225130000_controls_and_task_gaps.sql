-- Budget controls, project close-out, task correction and deletion, schedule
-- alerts, owner proposals, and task-driven project and milestone progress.

-- ---------------------------------------------------------------- money
-- BOQ lines change only through the contract baseline and approved revisions.
revoke insert, update, delete on public.boq_cost_heads from authenticated;

create function public.check_po_budget() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare budget numeric; committed numeric;
begin
  perform 1 from public.projects where id=new.project_id for update;
  select coalesce(sum(revised_budget_paise),0) into budget from public.boq_cost_heads where project_id=new.project_id;
  select coalesce(sum(amount_paise),0) into committed from public.purchase_orders
    where project_id=new.project_id and status<>'CANCELLED';
  if committed+new.amount_paise>budget then raise exception 'Purchase orders would exceed the project budget'; end if;
  return new;
end $$;
create trigger check_po_budget before insert on public.purchase_orders
  for each row execute function public.check_po_budget();

-- Budget use is billed value before GST, matching the dashboard.
create function public.check_bill_budget() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare budget numeric; used numeric;
begin
  select revised_budget_paise into budget from public.boq_cost_heads where id=new.cost_head_id for update;
  select coalesce(sum(taxable_paise),0) into used from public.payment_requests
    where cost_head_id=new.cost_head_id and status in ('APPROVED','PAID') and id<>new.id;
  if used+new.taxable_paise>budget then raise exception 'Bill exceeds the budget line. Approve a budget revision first'; end if;
  return new;
end $$;
create trigger check_bill_budget before update on public.payment_requests
  for each row when (old.status='PENDING_APPROVAL' and new.status='APPROVED')
  execute function public.check_bill_budget();

create function public.check_head_not_below_billed() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if new.revised_budget_paise < (select coalesce(sum(taxable_paise),0) from public.payment_requests
      where cost_head_id=new.id and status in ('APPROVED','PAID')) then
    raise exception 'Budget cannot go below the amount already billed';
  end if;
  return new;
end $$;
create trigger check_head_not_below_billed before update of revised_budget_paise on public.boq_cost_heads
  for each row when (new.revised_budget_paise<old.revised_budget_paise)
  execute function public.check_head_not_below_billed();

-- ---------------------------------------------------------------- close-out
create function public.check_project_close() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if exists (select 1 from public.project_tasks where project_id=new.id and status<>'completed')
     or exists (select 1 from public.project_milestones where project_id=new.id and status<>'completed') then
    raise exception 'Finish all tasks and milestones before completing the project';
  end if;
  return new;
end $$;
create trigger check_project_close before update of status on public.projects
  for each row when (new.status='completed' and old.status<>'completed')
  execute function public.check_project_close();

create function public.check_project_open() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if new.status<>'completed' and (tg_op='INSERT' or old.status='completed')
     and exists (select 1 from public.projects where id=new.project_id and status='completed') then
    raise exception 'Reopen the project first';
  end if;
  return new;
end $$;
create trigger check_project_open before insert or update on public.project_tasks
  for each row execute function public.check_project_open();
create trigger check_project_open before insert or update on public.project_milestones
  for each row execute function public.check_project_open();

-- ---------------------------------------------------------------- progress
alter table public.project_milestones add constraint milestone_project_key unique (id,project_id);
alter table public.project_tasks add column milestone_id uuid,
  add constraint task_milestone_fk foreign key (milestone_id,project_id)
    references public.project_milestones(id,project_id) on delete set null (milestone_id);

create function public.task_progress(p_project uuid) returns integer
language sql stable security definer set search_path=pg_catalog as $$
  select floor(sum(t.progress_pct::numeric*(t.end_date-t.start_date+1))/sum(t.end_date-t.start_date+1))::integer
  from public.project_tasks t where t.project_id=p_project
    and not exists (select 1 from public.project_tasks k where k.parent_task_id=t.id)
$$;

-- With tasks, project progress is calculated and manual values are ignored.
create function public.project_progress_from_tasks() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  new.progress_pct := coalesce(public.task_progress(new.id), new.progress_pct);
  return new;
end $$;
create trigger project_progress_from_tasks before update on public.projects
  for each row execute function public.project_progress_from_tasks();

-- A milestone with linked tasks takes its status and progress from them.
create function public.tasks_drive_milestone() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare total integer; done integer; stuck integer; fresh integer; pct integer;
begin
  select count(*), count(*) filter (where t.status='completed'), count(*) filter (where t.status='blocked'),
    count(*) filter (where t.status='planned'),
    floor(sum(t.progress_pct::numeric*(t.end_date-t.start_date+1))/sum(t.end_date-t.start_date+1))
  into total,done,stuck,fresh,pct
  from public.project_tasks t left join public.project_tasks p on p.id=t.parent_task_id
  where t.project_id=new.project_id and (t.milestone_id=new.id or p.milestone_id=new.id)
    and not exists (select 1 from public.project_tasks k where k.parent_task_id=t.id);
  if total=0 then return new; end if;
  new.status := case when done=total then 'completed' when stuck>0 then 'blocked'
    when fresh=total then 'planned' else 'in_progress' end;
  new.progress_pct := case when done=total then 100 when fresh=total then 0 else least(pct,99) end;
  new.completed_at := case when done=total then coalesce(new.completed_at,now()) end;
  return new;
end $$;
create trigger tasks_drive_milestone before insert or update on public.project_milestones
  for each row execute function public.tasks_drive_milestone();

create function public.sync_from_tasks() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare pid uuid := coalesce(new.project_id,old.project_id);
begin
  update public.projects set progress_pct=public.task_progress(pid)
    where id=pid and public.task_progress(pid) is distinct from progress_pct
      and public.task_progress(pid) is not null;
  update public.project_milestones m set sort_order=m.sort_order
    where m.project_id=pid and m.id in (
      select new.milestone_id union select old.milestone_id
      union select p.milestone_id from public.project_tasks p
        where p.id in (new.parent_task_id,old.parent_task_id));
  return null;
end $$;
create trigger sync_from_tasks after insert or update or delete on public.project_tasks
  for each row execute function public.sync_from_tasks();

create function public.set_task_milestone(p_task uuid,p_milestone uuid) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare t public.project_tasks;
begin
  select * into t from public.project_tasks where id=p_task for update;
  if not found or not public.has_permission(t.company_id,t.project_id,'projects.manage') then
    raise exception 'Task is unavailable';
  end if;
  update public.project_tasks set milestone_id=p_milestone where id=t.id;
end $$;

-- ---------------------------------------------------------------- delete and correct
create function public.is_owner_of(p_company uuid) returns boolean
language sql stable security definer set search_path=pg_catalog as $$
  select exists (select 1 from public.memberships m where m.company_id=p_company
    and m.user_id=auth.uid() and m.status='active' and public.role_is_owner(m.role_id))
$$;

-- Deleting a task must not erase the approval history that named it.
do $$
declare c text;
begin
  select conname into c from pg_constraint where contype='f'
    and conrelid='public.task_schedule_proposals'::regclass and confrelid='public.project_tasks'::regclass;
  execute format('alter table public.task_schedule_proposals drop constraint %I', c);
end $$;

create function public.delete_project_task(p_task uuid) returns void
language plpgsql security definer set search_path=pg_catalog as $$
declare t public.project_tasks; ids uuid[];
begin
  select * into t from public.project_tasks where id=p_task for update;
  if not found or not public.has_permission(t.company_id,t.project_id,'projects.manage') then
    raise exception 'Task is unavailable';
  end if;
  select array_agg(id) into ids from public.project_tasks where id=t.id or parent_task_id=t.id;
  -- Otherwise delete and re-create would get around schedule approval.
  if not public.is_owner_of(t.company_id) and (
    exists (select 1 from public.project_tasks where id=any(ids) and status<>'planned')
    or exists (select 1 from public.task_schedule_proposals s, jsonb_array_elements(s.changes) c
      where s.project_id=t.project_id and s.status='approved' and (c->>'task_id')::uuid=any(ids))
  ) then
    raise exception 'Only an owner can delete started or rescheduled work';
  end if;
  update public.task_schedule_proposals s set status='rejected',decided_by=auth.uid(),decided_at=now(),
    decision_notes='A task in this proposal was deleted'
  where s.project_id=t.project_id and s.status='pending' and exists (
    select 1 from jsonb_array_elements(s.changes) c where (c->>'task_id')::uuid=any(ids));
  delete from public.project_tasks where id=t.id;
end $$;

create function public.correct_task_dates(p_task uuid,p_start date,p_end date) returns void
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
    where (a.id in (t.id,t.parent_task_id) or b.id in (t.id,t.parent_task_id)) and b.start_date<=a.end_date
  ) then raise exception 'Those dates would break a dependency'; end if;
end $$;

-- ---------------------------------------------------------------- proposals
-- Owners may submit too, so an owner-only company can reschedule.
create or replace function public.can_submit_schedule_proposal(p_company_id uuid, p_project_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
  select public.has_permission(p_company_id,p_project_id,'projects.manage') and (
    public.is_owner_of(p_company_id)
    or exists (select 1 from public.memberships m join public.roles r on r.id=m.role_id
      where m.company_id=p_company_id and m.user_id=auth.uid() and m.status='active' and r.key='project_manager')
    or exists (select 1 from public.project_members pm join public.roles r on r.id=pm.role_id
      where pm.company_id=p_company_id and pm.project_id=p_project_id and pm.user_id=auth.uid() and r.key='project_manager'))
$$;

create function public.notify_on_schedule() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
  if tg_op='INSERT' then
    insert into public.notifications(company_id,user_id,title,body,link)
      select new.company_id,m.user_id,'Schedule change awaiting approval',new.reason,'/projects/'||new.project_id
      from public.memberships m where m.company_id=new.company_id and m.status='active'
        and public.role_is_owner(m.role_id) and m.user_id<>new.submitted_by;
  elsif new.status<>old.status and new.submitted_by<>new.decided_by then
    insert into public.notifications(company_id,user_id,title,body,link)
      values(new.company_id,new.submitted_by,'Schedule change '||new.status,new.reason,'/projects/'||new.project_id);
  end if;
  return new;
end $$;
create trigger notify_on_schedule after insert or update on public.task_schedule_proposals
  for each row execute function public.notify_on_schedule();

revoke all on function public.check_po_budget(), public.check_bill_budget(), public.check_head_not_below_billed(),
  public.check_project_close(), public.check_project_open(), public.task_progress(uuid),
  public.project_progress_from_tasks(), public.tasks_drive_milestone(), public.sync_from_tasks(),
  public.is_owner_of(uuid), public.notify_on_schedule(), public.set_task_milestone(uuid,uuid),
  public.delete_project_task(uuid), public.correct_task_dates(uuid,date,date) from public,anon,authenticated;
grant execute on function public.set_task_milestone(uuid,uuid), public.delete_project_task(uuid),
  public.correct_task_dates(uuid,date,date) to authenticated;

-- Calculate progress for projects that already have tasks.
update public.projects p set progress_pct=p.progress_pct
  where exists (select 1 from public.project_tasks t where t.project_id=p.id);
notify pgrst,'reload schema';
