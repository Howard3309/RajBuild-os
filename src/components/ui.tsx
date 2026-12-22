import type { ReactNode } from "react";
import type { BudgetHealth } from "@/lib/finance";
import type { ProjectStatus } from "@/lib/demo-data";

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

const tone = {
  ok: "bg-ok-bg text-ok", warn: "bg-warn-bg text-warn", crit: "bg-crit-bg text-crit", neutral: "bg-surface text-ink-soft ring-1 ring-inset ring-line",
} as const;

export function Pill({ kind, children }: { kind: keyof typeof tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone[kind]}`}>{children}</span>;
}

export function HealthPill({ health }: { health: BudgetHealth }) {
  const map = { healthy: ["ok", "On budget"], watch: ["warn", "Watch"], critical: ["crit", "Over budget risk"] } as const;
  return <Pill kind={map[health][0]}>{map[health][1]}</Pill>;
}

export function StatusPill({ status }: { status: ProjectStatus }) {
  const map = { planning: ["neutral", "Planning"], active: ["ok", "Active"], on_hold: ["warn", "On hold"], completed: ["neutral", "Completed"] } as const;
  return <Pill kind={map[status][0]}>{map[status][1]}</Pill>;
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-line bg-white ${className}`}>{children}</section>;
}

export function DemoNotice({ children }: { children: ReactNode }) {
  return (
    <div role="note" className="mb-5 rounded-md border border-warn/30 bg-warn-bg px-4 py-2.5 text-sm text-warn">
      <strong className="font-semibold">Demo data.</strong> {children}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-6 py-12 text-center">
      <p className="font-semibold text-ink">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">{children}</p>}
    </div>
  );
}

export function Forbidden({ what }: { what: string }) {
  return (
    <Panel>
      <EmptyState title="You don't have access to this page">{`Your role does not include permission to ${what}. Ask a company administrator if you need it.`}</EmptyState>
    </Panel>
  );
}
