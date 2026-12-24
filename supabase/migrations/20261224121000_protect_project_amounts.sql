-- Deploy after clients have switched to the masked project and BOQ registers.
-- RLS controls rows. Column grants keep raw amounts out of project metadata.
revoke select,insert,update on public.projects from public,anon,authenticated;
grant select (id,company_id,code,name,location,status,start_date,target_end_date,
              created_by,created_at,progress_pct,rera_number,state_code,state_name,project_type)
  on public.projects to authenticated;
grant insert (id,company_id,code,name,location,status,start_date,target_end_date,
              created_by,progress_pct,rera_number,state_code,state_name,project_type,contract_value_paise),
      update (company_id,code,name,location,status,start_date,target_end_date,
              progress_pct,rera_number,state_code,state_name,project_type,contract_value_paise)
  on public.projects to authenticated;

-- Preserve the price on non-financial edits and reject unauthorized explicit writes.
create function public.guard_project_price() returns trigger
language plpgsql security invoker set search_path=pg_catalog as $$
begin
  if current_user='authenticated'
    and (tg_op='UPDATE' or new.contract_value_paise is not null)
    and not public.has_permission(new.company_id,new.id,'budget.view')
  then raise exception 'Budget access required to set a contract value' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function public.guard_project_price() from public,anon,authenticated;
create trigger guard_project_price before insert or update of contract_value_paise on public.projects
  for each row execute function public.guard_project_price();

-- The initial cost heads add up to the contract. Labels remain available via
-- boq_register; dashboard_finance still reads the full rows under caller RLS.
create policy boq_financial_access on public.boq_cost_heads as restrictive
  for select to authenticated using (
    public.has_permission(company_id,project_id,'projects.view')
    and public.has_permission(company_id,project_id,'budget.view')
  );

-- Historical audit snapshots must also obey finance scope. The audit screen
-- uses audit_register for non-sensitive event metadata. No history is changed.
create policy audit_project_amounts on public.audit_logs as restrictive
  for select to authenticated using (
    case
      when table_name='projects' then public.has_permission(company_id,record_id,'budget.view')
      when table_name='boq_cost_heads' then
        (old_data is null or public.has_permission(company_id,(old_data->>'project_id')::uuid,'budget.view'))
        and (new_data is null or public.has_permission(company_id,(new_data->>'project_id')::uuid,'budget.view'))
      else true
    end
  );
notify pgrst, 'reload schema';
