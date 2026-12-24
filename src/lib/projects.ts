import "server-only";
import { createSupabaseServerClient } from "./supabase/server";
import type { Session } from "./session";
import { DEMO_PROJECTS, type DemoProject, type ProjectStatus } from "./demo-data";
import { visibleProjectIds } from "./permissions";

export type ProjectRow = {
  id: string; code: string; name: string; location: string | null; status: ProjectStatus;
  targetEndDate: string | null; contractValuePaise: number | null; progressPct: number;
  startDate: string | null;
  reraNumber: string | null; stateCode: string | null; stateName: string | null;
  projectType: "RESIDENTIAL_HIGHRISE" | "COMMERCIAL_PARK" | "INDUSTRIAL_LOGISTICS" | "VILLA_TOWNSHIP";
};

export async function listProjects(s: Session): Promise<ProjectRow[]> {
  if (s.mode === "demo") {
    const ids = visibleProjectIds(s.grants, DEMO_PROJECTS.map((p) => p.id));
    return DEMO_PROJECTS.filter((p) => ids.includes(p.id)).map((p) => ({
      id: p.id, code: p.code, name: p.name, location: p.location, status: p.status, targetEndDate: p.targetEndDate,
      contractValuePaise: p.budget, progressPct: p.progressPct, startDate: null,
      reraNumber: null, stateCode: "27", stateName: "Maharashtra", projectType: "RESIDENTIAL_HIGHRISE",
    }));
  }
  // Row Level Security returns only the projects this user may view.
  const supabase = await createSupabaseServerClient();
  const projects: ProjectRow[] = [];
  // Request the count to detect server caps lower than the requested page size.
  for (;;) {
    const { data, error, count } = await supabase.from("projects")
      .select("id, code, name, location, status, start_date, target_end_date, contract_value_paise, progress_pct, rera_number, state_code, state_name, project_type", { count: "exact" })
      .eq("company_id", s.company.id).order("code").order("id")
      .range(projects.length, projects.length + 499);
    if (error || count === null) throw new Error("Failed to load project list");
    projects.push(...data.map((p) => ({
        id: p.id, code: p.code, name: p.name, location: p.location, status: p.status as ProjectStatus,
        targetEndDate: p.target_end_date, contractValuePaise: p.contract_value_paise === null ? null : Number(p.contract_value_paise),
        progressPct: p.progress_pct ?? 0, startDate: p.start_date,
        reraNumber: p.rera_number, stateCode: p.state_code, stateName: p.state_name,
        projectType: p.project_type ?? "RESIDENTIAL_HIGHRISE",
    })));
    if (projects.length >= count) return projects;
    if (!data.length) throw new Error("Project list changed while loading");
  }
}

export function listDemoProjects(s: Session): DemoProject[] {
  const ids = visibleProjectIds(s.grants, DEMO_PROJECTS.map((p) => p.id));
  return DEMO_PROJECTS.filter((p) => ids.includes(p.id));
}
