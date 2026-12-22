-- RajBuild OS 8609c30, source 0006_atomic_workflows.sql
-- Atomic maker-checker workflows and baseline BOQ generation

create function public.create_project_boq() returns trigger
language plpgsql security definer set search_path=public as $$
declare
  budget bigint;
  civil bigint;
  mep bigint;
begin
  budget := coalesce(new.contract_value_paise,new.original_budget_paise);
  if budget is null or budget <= 0 then return new; end if;
  civil := round(budget * 0.55);
  mep := round(budget * 0.25);
  insert into boq_cost_heads(company_id,project_id,cost_code,title,original_budget_paise,revised_budget_paise)
  values
    (new.company_id,new.id,'BOQ-01','Civil, Excavation & RCC Structure',civil,civil),
    (new.company_id,new.id,'BOQ-02','MEP, Elevators & Utilities',mep,mep),
    (new.company_id,new.id,'BOQ-03','Finishing, Approvals & Consultancy',budget-civil-mep,budget-civil-mep);
  update projects set original_budget_paise=budget,revised_budget_paise=budget where id=new.id;
  return new;
end $$;

create trigger projects_create_boq after insert on public.projects
  for each row execute function public.create_project_boq();

create function public.decide_payment_request(p_payment_id uuid,p_decision text,p_review_notes text)
returns void language plpgsql security definer set search_path=public as $$
declare p payment_requests;
begin
  if p_decision not in ('APPROVED','REJECTED') then raise exception 'invalid payment decision'; end if;
  if char_length(coalesce(p_review_notes,'')) < 4 then raise exception 'review notes required'; end if;
  select * into p from payment_requests where id=p_payment_id;
  if not found then raise exception 'payment request not found'; end if;
  if p.status <> 'PENDING_APPROVAL' then raise exception 'payment request is not pending'; end if;
  if p.submitted_by_user_id=auth.uid() then raise exception 'maker-checker violation'; end if;
  if not has_permission(p.company_id,p.project_id,'payments.approve')
     and not has_permission(p.company_id,p.project_id,'expenses.approve') then
    raise exception 'not authorised to decide payment';
  end if;
  update payment_requests set status=p_decision,reviewed_by_user_id=auth.uid(),reviewed_at=now(),review_notes=p_review_notes
  where id=p_payment_id;
  insert into audit_logs(company_id,actor_id,action,table_name,record_id,new_data)
  values(p.company_id,auth.uid(),p_decision,'payment_requests',p_payment_id, jsonb_build_object('review_notes',p_review_notes));
end $$;

create function public.mark_payment_paid(p_payment_id uuid,p_utr text)
returns void language plpgsql security definer set search_path=public as $$
declare p payment_requests;
begin
  if p_utr !~ '^[A-Za-z0-9-]{6,}$' then raise exception 'invalid UTR'; end if;
  select * into p from payment_requests where id=p_payment_id;
  if not found then raise exception 'payment request not found'; end if;
  if p.status <> 'APPROVED' then raise exception 'payment request is not approved'; end if;
  if not has_permission(p.company_id,p.project_id,'payments.approve') then raise exception 'not authorised to record payment'; end if;
  update payment_requests set status='PAID',paid_by_user_id=auth.uid(),paid_at=now(),utr_reference=upper(p_utr)
  where id=p_payment_id;
  insert into audit_logs(company_id,actor_id,action,table_name,record_id,new_data)
  values(p.company_id,auth.uid(),'PAID','payment_requests',p_payment_id,jsonb_build_object('utr_reference',upper(p_utr)));
end $$;

create function public.decide_budget_revision(p_revision_id uuid,p_decision text,p_review_notes text)
returns void language plpgsql security definer set search_path=public as $$
declare r budget_revisions; h boq_cost_heads;
begin
  if p_decision not in ('APPROVED','REJECTED') then raise exception 'invalid budget decision'; end if;
  if char_length(coalesce(p_review_notes,'')) < 4 then raise exception 'review notes required'; end if;
  select * into r from budget_revisions where id=p_revision_id;
  if not found then raise exception 'budget revision not found'; end if;
  if r.status <> 'PENDING_APPROVAL' then raise exception 'budget revision is not pending'; end if;
  if r.submitted_by_user_id=auth.uid() then raise exception 'maker-checker violation'; end if;
  if not has_permission(r.company_id,r.project_id,'budget.manage') then raise exception 'not authorised to decide budget revision'; end if;

  update budget_revisions set status=p_decision,reviewed_by_user_id=auth.uid(),reviewed_at=now(),review_notes=p_review_notes
  where id=p_revision_id;

  if p_decision='APPROVED' then
    select * into h from boq_cost_heads where id=r.cost_head_id;
    if h.revised_budget_paise+r.delta_paise <= 0 then raise exception 'revision would reduce cost head below zero'; end if;
    update boq_cost_heads set approved_amendments_paise=approved_amendments_paise+r.delta_paise,
      revised_budget_paise=revised_budget_paise+r.delta_paise where id=r.cost_head_id;
    update projects set revised_budget_paise=revised_budget_paise+r.delta_paise where id=r.project_id;
  end if;

  insert into audit_logs(company_id,actor_id,action,table_name,record_id,new_data)
  values(r.company_id,auth.uid(),p_decision,'budget_revisions',p_revision_id,jsonb_build_object('review_notes',p_review_notes));
end $$;

revoke all on function public.create_project_boq() from public;
revoke all on function public.decide_payment_request(uuid,text,text) from public;
revoke all on function public.mark_payment_paid(uuid,text) from public;
revoke all on function public.decide_budget_revision(uuid,text,text) from public;
grant execute on function public.decide_payment_request(uuid,text,text),public.mark_payment_paid(uuid,text),public.decide_budget_revision(uuid,text,text) to authenticated;

create trigger audit_vendors after insert or update or delete on public.vendors for each row execute function public.audit_row();
create trigger audit_boq after insert or update or delete on public.boq_cost_heads for each row execute function public.audit_row();
create trigger audit_payments after insert or update or delete on public.payment_requests for each row execute function public.audit_row();
create trigger audit_revisions after insert or update or delete on public.budget_revisions for each row execute function public.audit_row();
create trigger audit_dprs after insert or update or delete on public.site_dprs for each row execute function public.audit_row();

revoke execute on function public.create_project_boq() from anon, authenticated;
revoke execute on function public.decide_payment_request(uuid,text,text), public.mark_payment_paid(uuid,text),
  public.decide_budget_revision(uuid,text,text) from anon;
