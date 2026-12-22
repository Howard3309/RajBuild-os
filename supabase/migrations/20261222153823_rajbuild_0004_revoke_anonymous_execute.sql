-- RajBuild OS 8609c30, source 0004_revoke_anonymous_execute.sql
-- Security hardening: prevent anonymous callers from executing permission helpers.
-- PUBLIC has EXECUTE on functions by default, so grants to authenticated alone are not sufficient.

revoke all on function public.is_company_member(uuid) from public;
revoke all on function public.has_permission(uuid, uuid, text) from public;
revoke all on function public.create_company(text) from public;
revoke all on function public.accept_invitation(text) from public;

grant execute on function public.is_company_member(uuid), public.has_permission(uuid, uuid, text) to authenticated;
grant execute on function public.create_company(text), public.accept_invitation(text) to authenticated;

revoke all on function public.role_is_owner(uuid) from public;
revoke all on function public.role_usable_in(uuid, uuid) from public;
revoke all on function public.shares_company_with(uuid) from public;
grant execute on function public.role_is_owner(uuid), public.role_usable_in(uuid, uuid), public.shares_company_with(uuid) to authenticated;

revoke all on function public.handle_new_user() from public;
revoke all on function public.audit_row() from public;
revoke all on function public.audit_append_only() from public;
revoke all on function public.prevent_tenant_change() from public;
