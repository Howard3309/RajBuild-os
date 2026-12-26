import { PortfolioTable, type Project, type Summary } from "./PortfolioTable";
import { createSupabaseServerClient } from "@/lib/supabase/server";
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
  return <PortfolioTable projects={projects} summaries={data as Summary[]} />;
}
