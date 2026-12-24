-- Legacy milestones with only a due date remain point milestones.
alter table public.project_milestones
  add column start_date date,
  add column progress_pct smallint check (progress_pct between 0 and 100),
  add constraint milestone_dates check (start_date is null or (due_date is not null and start_date <= due_date));
update public.project_milestones set progress_pct=100 where status='completed';
update public.project_milestones set progress_pct=0 where status='planned';

-- Maintain consistency for new edits as well as clients still sending status alone.
create function public.normalize_milestone() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if new.status='completed' then
    new.progress_pct:=100;
    new.completed_at:=coalesce(old.completed_at,now());
  else
    new.completed_at:=null;
    if new.status='planned' then new.progress_pct:=0;
    elsif new.progress_pct=100 then
      if tg_op='UPDATE' and old.status='completed' then new.progress_pct:=null;
      else raise exception 'Choose completed for 100 percent progress'; end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.normalize_milestone() from public,anon,authenticated;
create trigger normalize_milestone before insert or update on public.project_milestones
  for each row execute function public.normalize_milestone();

-- A manager may reschedule another manager's milestone without changing authorship.
drop policy project_milestones_write on public.project_milestones;
create policy milestone_insert on public.project_milestones for insert to authenticated
  with check (created_by=auth.uid() and public.has_permission(company_id,project_id,'projects.manage'));
create policy milestone_update on public.project_milestones for update to authenticated
  using (public.has_permission(company_id,project_id,'projects.manage'))
  with check (public.has_permission(company_id,project_id,'projects.manage'));
create policy milestone_delete on public.project_milestones for delete to authenticated
  using (public.has_permission(company_id,project_id,'projects.manage'));
revoke update on public.project_milestones from authenticated;
grant update (name,start_date,due_date,status,progress_pct,sort_order,completed_at)
  on public.project_milestones to authenticated;

-- The site team's estimate is a dated observation. It does not update projects.
alter table public.site_dprs add column site_progress_pct smallint check (site_progress_pct between 0 and 100);
create index site_reporting_days on public.site_dprs(company_id,project_id,report_date desc,logged_at desc,id desc);
notify pgrst,'reload schema';

-- Use the latest crew reading for each day. Material quantities and incidents
-- are per report and additive. A missing percentage is never a zero reading.
create function public.site_reporting_days(p_company uuid,p_project uuid)
returns table (day date, progress smallint, crew bigint, concrete numeric, steel numeric, incidents bigint)
language sql stable security invoker set search_path=pg_catalog as $$
  select report_date,
    (array_agg(site_progress_pct order by logged_at desc,id desc) filter (where site_progress_pct is not null))[1],
    (array_agg(skilled_labour_count::bigint+unskilled_labour_count order by logged_at desc,id desc))[1],
    sum(concrete_poured_cum),sum(steel_consumed_mt),sum(safety_incident_count)
  from public.site_dprs where company_id=p_company and project_id=p_project
  group by report_date order by report_date desc limit 14
$$;
revoke all on function public.site_reporting_days(uuid,uuid) from public,anon,authenticated;
grant execute on function public.site_reporting_days(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
