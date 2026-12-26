-- Replays of the same mobile submission may only create one report.
alter table public.site_dprs add column offline_id uuid;
create unique index mobile_submission on public.site_dprs(company_id,logged_by_user_id,offline_id)
 where offline_id is not null;

create table public.project_briefs(
 company_id uuid not null,project_id uuid not null, period_end date not null, days integer not null check(days in (1,7)),
 body text not null, risk boolean not null, escalated boolean not null, generated_at timestamptz not null default now(),
 primary key(project_id,period_end,days),
 foreign key(project_id,company_id) references public.projects(id,company_id) on delete cascade
);
alter table public.project_briefs enable row level security;
revoke all on public.project_briefs from public,anon,authenticated;
grant select on public.project_briefs to authenticated;
create policy brief_managers on public.project_briefs for select to authenticated
 using(public.has_permission(company_id,project_id,'projects.view') and public.has_permission(company_id,project_id,'projects.manage'));

-- Run as the scheduler owner. No API user can invoke a cross-company job.
create function public.generate_project_briefs(cutoff date default ((now() at time zone 'Asia/Kolkata')::date - 1))
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 p record; span integer; late integer; held integer; critical_late integer; slip integer;
 report_days integer; finished integer; danger boolean; escalate boolean; previous boolean;
 message text; saved integer:=0; report_title text; behind boolean;
begin
 for p in select id,company_id,code,progress_pct,target_end_date from public.projects
  where status='active' and (start_date is null or start_date<=cutoff)
    and (created_at at time zone 'Asia/Kolkata')::date<=cutoff
 loop
  select count(*) filter(where end_date<=cutoff),count(*) filter(where status='blocked'),
   count(*) filter(where end_date<=cutoff-2), count(*) filter(where end_date>cutoff and end_date<=cutoff+7
    and progress_pct < 100*(cutoff-start_date+1)::numeric/greatest(1,end_date-start_date+1)-10)
  into late,held,critical_late,slip from public.project_tasks t
   where project_id=p.id and status<>'completed' and not exists(select from public.project_tasks k where k.parent_task_id=t.id);
  behind:=coalesce(p.target_end_date<=cutoff and p.progress_pct<100,false);
  danger:=late+held+slip>0 or behind;
  select exists(select from public.project_briefs b where b.project_id=p.id and b.days=1 and b.period_end=cutoff-1 and b.risk) into previous;
  escalate:=danger and (previous or critical_late>0 or behind);
  foreach span in array array[1,7] loop
   if span=7 and extract(isodow from cutoff)<>7 then continue; end if;
   select count(*) into finished from public.project_tasks where project_id=p.id and status='completed'
    and actual_finish between cutoff-span+1 and cutoff;
   select count(*) into report_days from (
     select report_date from public.site_dprs where project_id=p.id and report_date between cutoff-span+1 and cutoff
     union select work_date from public.site_measurements where project_id=p.id and decision='verified' and work_date between cutoff-span+1 and cutoff
   ) d;
   message:=format('%s to %s · %s%% official progress · %s tasks finished · %s days reported · %s overdue · %s blocked · %s near-term risks%s',
    cutoff-span+1,cutoff,p.progress_pct,finished,report_days,late,held,slip,case when behind then ' · Handover due' else '' end);
   insert into public.project_briefs(company_id,project_id,period_end,days,body,risk,escalated)
    values(p.company_id,p.id,cutoff,span,message,danger,escalate) on conflict do nothing;
   if not found then continue; end if;
   saved:=saved+1;
   report_title:=p.code || case when span=7 then ' · Weekly summary' when danger then ' · Daily delay alert' else ' · Daily summary' end;
   insert into public.notifications(company_id,user_id,title,body,link)
    select p.company_id,m.user_id,
      case when span=1 and escalate and r.key='owner' then p.code||' · Escalated schedule risk' else report_title end,
      message,'/projects/'||p.id||'/forecast'
    from public.memberships m join public.roles r on r.id=m.role_id
    where m.company_id=p.company_id and m.status='active' and
     (exists(select from public.role_permissions x where x.role_id=m.role_id and x.permission_key='projects.manage')
      or exists(select from public.project_members pm join public.role_permissions x on pm.role_id=x.role_id
         where pm.project_id=p.id and pm.company_id=p.company_id and pm.user_id=m.user_id and x.permission_key='projects.manage'));
  end loop;
 end loop;
 return saved;
end $$;
revoke all on function public.generate_project_briefs(date) from public,anon,authenticated;

-- Supabase cron runs in UTC. Local test databases without the extension can call the job directly.
do $job$
begin
 if exists(select from pg_available_extensions where name='pg_cron') then
  create extension if not exists pg_cron;
  perform cron.schedule('rajbuild-management-briefs','30 0 * * *','select public.generate_project_briefs()');
 end if;
end $job$;
