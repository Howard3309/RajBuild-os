import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { Box, Grid } from "../projects/[id]/site/Boxes";
import { pp } from "@/lib/control/metrics";

type Project = { id: string; name: string; targetEndDate: string | null };
type Summary = {
  project_id: string;
  revision: number;
  planned_finish: string;
  running: number;
  paused: number;
  planned: number;
  achieved: number;
  committed: number;
  met: number;
};
export async function ExecutionPortfolio({
  projects,
  company,
}: {
  projects: Project[];
  company: string;
}) {
  const db = await createSupabaseServerClient();
  const { data, error } = await db.rpc("execution_portfolio", { cid: company });
  if (error)
    return (
      <p className="mb-4 text-warn">
        Execution portfolio is currently unavailable.
      </p>
    );
  const current = new Map((data as Summary[]).map((r) => [r.project_id, r]));
  return (
    <Box
      title="Execution portfolio"
      hint="Latest published finish, current site activity, today’s commitments and Percent Plan Complete for the last seven closed days. Select a project to open its control board."
    >
      <Grid
        headers={[
          "Project",
          "Revision",
          "Target",
          "Planned finish",
          "Running",
          "Paused",
          "Met today",
          "7-day PPC",
        ]}
        rows={projects.map((p) => {
          const r = current.get(p.id),
            finish = r?.planned_finish.slice(0, 10);
          return [
            <Link
              key={p.id}
              className="font-semibold underline"
              href={"/projects/" + p.id + "/control"}
            >
              {p.name}
            </Link>,
            r?.revision ?? "Unpublished",
            p.targetEndDate ?? "—",
            <span
              key="finish"
              className={
                finish && p.targetEndDate && finish > p.targetEndDate
                  ? "font-semibold text-crit"
                  : ""
              }
            >
              {finish ?? "—"}
            </span>,
            r?.running ?? 0,
            r?.paused ?? 0,
            (r?.achieved ?? 0) + " / " + (r?.planned ?? 0),
            pp(r?.met ?? 0, r?.committed ?? 0),
          ];
        })}
      />
    </Box>
  );
}
