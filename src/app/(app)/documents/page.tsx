import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { listProjects } from "@/lib/projects";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DemoNotice, EmptyState, PageHeader, Panel } from "@/components/ui";
import { DocumentReferenceForm, DocumentUploadForm } from "../operations/OperationForms";

export default async function DocumentsPage() {
  const session = await requireSession();
  const header = <PageHeader title="Documents" subtitle="Project files and secure external references." />;
  if (session.mode === "demo") return <>{header}<DemoNotice>Connect Supabase to upload and access project documents.</DemoNotice></>;

  const supabase = await createSupabaseServerClient();
  const [projects, documents] = await Promise.all([
    listProjects(session),
    supabase.from("project_documents").select("id,project_id,title,document_type,external_url,storage_path,file_name")
      .eq("company_id", session.company.id).order("created_at", { ascending: false }),
  ]);
  if (documents.error) return <>{header}<Panel><EmptyState title="Documents could not be loaded">Refresh the page to try again.</EmptyState></Panel></>;
  const manageableProjects = projects.filter((project) => can(session.grants, "documents.manage", project.id));
  const projectCodes = new Map(projects.map((project) => [project.id, project.code]));

  return (
    <>
      {header}
      {manageableProjects.length > 0 && <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Panel><h2 className="border-b border-line px-5 py-3 font-semibold">Upload document</h2><DocumentUploadForm projects={manageableProjects} /></Panel>
        <Panel><h2 className="border-b border-line px-5 py-3 font-semibold">Add external reference</h2><DocumentReferenceForm projects={manageableProjects} /></Panel>
      </div>}
      <Panel>
        <h2 className="border-b border-line px-5 py-3 font-semibold">Project documents</h2>
        {documents.data.length === 0 ? <EmptyState title="No documents">Project uploads and links will appear here.</EmptyState> : <ul className="divide-y divide-line">
          {documents.data.map((document) => <li key={document.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div>
              <p className="font-semibold text-ink">{document.title}</p>
              <p className="text-xs text-ink-faint">{projectCodes.get(document.project_id)} · {document.document_type}{document.file_name && ` · ${document.file_name}`}</p>
            </div>
            {document.external_url?.startsWith("https://")
              ? <a href={document.external_url} target="_blank" rel="noreferrer" className="text-sm font-medium text-navy-700 underline">Open link</a>
              : document.storage_path
                ? <a download href={`/documents/${document.id}/download`} className="text-sm font-medium text-navy-700 underline">Download</a>
                : <span className="text-sm text-ink-soft">File unavailable</span>}
          </li>)}
        </ul>}
      </Panel>
    </>
  );
}
