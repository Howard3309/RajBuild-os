import { allOptions, registerPage, type PageQuery } from "@/lib/pagination";
import { RegisterPager } from "@/components/RegisterPager";
import { requireSession } from "@/lib/session";
import { can } from "@/lib/permissions";
import { listProjects } from "@/lib/projects";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DemoNotice, EmptyState, PageHeader, Panel } from "@/components/ui";
import { InventoryForm, StockMovementForm } from "../operations/OperationForms";

const formatQuantity = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

export default async function InventoryPage({ searchParams }: {searchParams: Promise<PageQuery>}) {
  const query = await searchParams;
  const session = await requireSession();
  const header = <PageHeader title="Inventory" subtitle="Stock balances, reorder levels and recent movements." />;
  if (session.mode === "demo") return <>{header}<DemoNotice>Connect Supabase to manage inventory.</DemoNotice></>;

  const supabase = await createSupabaseServerClient();
  const [projects, items, movements, movementOptions] = await Promise.all([
    listProjects(session),
    registerPage(query.items, (start,end) => supabase.from("inventory_balances").select("id,project_id,sku,name,unit,reorder_level,balance", {count:"exact"}).eq("company_id", session.company.id).order("name").order("id").range(start,end)),
    registerPage(query.movements, (start,end) => supabase.from("stock_movements").select("id,item_id,movement_type,quantity,reference,notes,inventory_items(name,unit)", {count:"exact"}).eq("company_id", session.company.id)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).range(start,end)),
    allOptions((start,end) => supabase.from("inventory_balances").select("id,project_id,sku,name,unit", {count:"exact"}).eq("company_id", session.company.id).order("name").order("id").range(start,end)),
  ]);

  const stockProjects = projects.filter((project) => can(session.grants, "inventory.manage", project.id));
  const projectCodes = new Map(projects.map((project) => [project.id, project.code]));
  const movementItems = movementOptions.filter(item => can(session.grants,"inventory.manage",item.project_id)).map((item) => ({
    id: item.id, label: `${projectCodes.get(item.project_id) ?? ""} · ${item.sku} · ${item.name} (${item.unit})`,
  }));

  return (
    <>
      {header}
      {stockProjects.length > 0 && <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Panel><h2 className="border-b border-line px-5 py-3 font-semibold">Add stock item</h2><InventoryForm projects={stockProjects} /></Panel>
        <Panel>
          <h2 className="border-b border-line px-5 py-3 font-semibold">Record movement</h2>
          {movementItems.length > 0 ? <StockMovementForm items={movementItems} /> : <EmptyState title="No stock items">Add an item to start recording movements.</EmptyState>}
        </Panel>
      </div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <h2 id="items" className="border-b border-line px-5 py-3 font-semibold">Stock on hand</h2>
          {items.rows.length === 0 ? <EmptyState title="No inventory items">Items from your projects will appear here.</EmptyState> : <ul className="divide-y divide-line">
            {items.rows.map((item) => <li key={item.id} className="flex items-start justify-between gap-3 px-5 py-3">
              <div><p className="font-semibold text-ink">{item.name}</p><p className="text-xs text-ink-faint">{projectCodes.get(item.project_id)} · {item.sku} · Reorder at {formatQuantity.format(item.reorder_level)} {item.unit}</p></div>
              <div className="text-right">
                <p className="whitespace-nowrap text-sm font-semibold">{formatQuantity.format(item.balance)} {item.unit}</p>
                {item.balance <= item.reorder_level && <p className="text-xs font-medium text-warn">At or below reorder level</p>}
              </div>
            </li>)}
          </ul>}
          <RegisterPager path="/inventory" label="Items" field="items" page={items.page} total={items.total} other={{movements: movements.page}} />
        </Panel>
        <Panel>
          <h2 id="movements" className="border-b border-line px-5 py-3 font-semibold">Recent movements</h2>
          {movements.rows.length === 0 ? <EmptyState title="No movements">Receipts, issues and adjustments will appear here.</EmptyState> : <ul className="divide-y divide-line">
            {movements.rows.map((movement) => {
              const item = Array.isArray(movement.inventory_items) ? movement.inventory_items[0] : movement.inventory_items;
              return <li key={movement.id} className="flex justify-between gap-3 px-5 py-3">
                <div>
                  <p className="font-semibold text-ink">{item?.name ?? "Stock item"}</p>
                  <p className="text-xs text-ink-faint">{movement.movement_type}{movement.reference && ` · ${movement.reference}`}</p>
                  {movement.notes && <p className="text-sm text-ink-soft">{movement.notes}</p>}
                </div>
                <p className="whitespace-nowrap text-sm font-medium">{movement.quantity > 0 ? "+" : ""}{formatQuantity.format(movement.quantity)} {item?.unit}</p>
              </li>;
            })}
          </ul>}
          <RegisterPager path="/inventory" label="Movements" field="movements" page={movements.page} total={movements.total} other={{items: items.page}} />
        </Panel>
      </div>
    </>
  );
}
