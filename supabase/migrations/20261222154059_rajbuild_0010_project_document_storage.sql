-- RajBuild OS 8609c30, source 0010_project_document_storage.sql

do $guard$
begin
  if exists (select from storage.buckets where id='project-documents' or name='project-documents')
    or exists (select from pg_policies where schemaname='storage' and tablename='objects' and policyname in ('project_documents_insert','project_documents_select','project_documents_update','project_documents_delete')) then
    raise exception 'Existing document bucket or policies found. Check before installing.';
  end if;
end $guard$;
-- Resolve the outer storage object path explicitly because projects also has a name column.
-- Supabase Storage bucket and RLS policies for project documents

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
    values(
      'project-documents',
      'project-documents',
      false,
      52428800,
      array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','image/jpeg','image/png','image/webp','text/plain']
    )
    on conflict (id) do update set
      public=excluded.public,
      file_size_limit=excluded.file_size_limit,
      allowed_mime_types=excluded.allowed_mime_types;
  end if;
end $$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists project_documents_insert on storage.objects';
    execute 'drop policy if exists project_documents_select on storage.objects';
    execute 'drop policy if exists project_documents_update on storage.objects';
    execute 'drop policy if exists project_documents_delete on storage.objects';
    execute $policy$
      create policy project_documents_insert on storage.objects for insert to authenticated
      with check (
        bucket_id='project-documents'
        and exists (
          select 1 from public.projects p
          where p.id::text=split_part(storage.objects.name,'/',2)
            and p.company_id::text=split_part(storage.objects.name,'/',1)
            and public.has_permission(p.company_id,p.id,'documents.manage')
        )
      )
    $policy$;
    execute $policy$
      create policy project_documents_select on storage.objects for select to authenticated
      using (
        bucket_id='project-documents'
        and exists (
          select 1 from public.projects p
          where p.id::text=split_part(storage.objects.name,'/',2)
            and p.company_id::text=split_part(storage.objects.name,'/',1)
            and public.has_permission(p.company_id,p.id,'projects.view')
        )
      )
    $policy$;
    execute $policy$
      create policy project_documents_update on storage.objects for update to authenticated
      using (
        bucket_id='project-documents'
        and exists (
          select 1 from public.projects p
          where p.id::text=split_part(storage.objects.name,'/',2)
            and p.company_id::text=split_part(storage.objects.name,'/',1)
            and public.has_permission(p.company_id,p.id,'documents.manage')
        )
      )
      with check (
        bucket_id='project-documents'
        and exists (
          select 1 from public.projects p
          where p.id::text=split_part(storage.objects.name,'/',2)
            and p.company_id::text=split_part(storage.objects.name,'/',1)
            and public.has_permission(p.company_id,p.id,'documents.manage')
        )
      )
    $policy$;
    execute $policy$
      create policy project_documents_delete on storage.objects for delete to authenticated
      using (
        bucket_id='project-documents'
        and exists (
          select 1 from public.projects p
          where p.id::text=split_part(storage.objects.name,'/',2)
            and p.company_id::text=split_part(storage.objects.name,'/',1)
            and public.has_permission(p.company_id,p.id,'documents.manage')
        )
      )
    $policy$;
  end if;
end $$;
