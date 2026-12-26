// Run once against a fresh disposable local cluster with the pg package available.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
const { Client } = createRequire(import.meta.url)("pg");
const host = process.argv[2];
assert(host?.startsWith("/"), "Pass a private Unix socket directory");
const clients = Array.from(
  { length: 3 },
  () =>
    new Client({
      host,
      port: Number(process.argv[3]),
      user: "postgres",
      database: "postgres",
      statement_timeout: 8000,
    }),
);
const [db, a, b] = clients;
const one = async (sql, args) => (await db.query(sql, args)).rows[0];
async function race(sql, first, second, error) {
  await a.query("begin");
  try {
    await a.query(sql, first);
    const loser = b.query(sql, second).then(
      () => null,
      (e) => e.message,
    );
    // Require actual lock contention before releasing the winner.
    let waiting = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      if (
        (
          await one("select $1=any(pg_blocking_pids($2)) as blocked", [
            a.processID,
            b.processID,
          ])
        ).blocked
      ) {
        waiting = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert(waiting, "second connection did not block");
    await a.query("commit");
    assert.match(await loser, error);
    console.log("Verified contention:", error.source);
  } finally {
    await a.query("rollback");
  }
}
async function run() {
  await Promise.all(clients.map((c) => c.connect()));
  assert.equal(
    (
      await one(
        "select count(*)::int as n from pg_tables where schemaname='public'",
      )
    ).n,
    0,
    "Expected an empty cluster",
  );
  await db.query("begin");
  await db.query(fs.readFileSync("tests/db/auth-stub.sql", "utf8"));
  for (const file of fs
    .readdirSync("supabase/migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    await db.query(fs.readFileSync("supabase/migrations/" + file, "utf8"));
  }
  const { id: owner } = await one(
    "insert into auth.users(email) values ('owner@example.test') returning id",
  );
  const { id: maker } = await one(
    "insert into auth.users(email) values ('maker@example.test') returning id",
  );
  for (const c of clients)
    await c.query("select set_config('request.jwt.claim.sub',$1,false)", [
      owner,
    ]);
  const { id: company } = await one(
    "select create_company('Concurrency test') as id",
  );
  const { id: project } = await one(
    "insert into projects(company_id,code,name,contract_value_paise) values ($1,'RACE','Test project',100000) returning id",
    [company],
  );
  const { id: vendor } = await one(
    "insert into vendors(company_id,name,trade_category,gstin,state_code,state_name,contractor_type,default_tds_section) values ($1,'Vendor','Steel','27AABCC1111C1Z1','27','Maharashtra','COMPANY_FIRM','NONE') returning id",
    [company],
  );
  const ids = [company, project];
  const { id: item } = await one(
    "insert into inventory_items(company_id,project_id,sku,name,unit) values ($1,$2,'MAT','Material','kg') returning id",
    ids,
  );
  const stock =
    "insert into stock_movements(company_id,project_id,item_id,actor_id,movement_type,quantity) values ($1,$2,$3,auth.uid(),$4,$5)";
  await db.query(stock, [...ids, item, "RECEIPT", 10]);
  const bills = (
    await db.query(
      `insert into payment_requests(company_id,project_id,cost_head_id,vendor_id,bill_number,work_description,taxable_paise,gst_rate_percent,supply_type,cgst_paise,sgst_paise,total_gst_paise,gross_invoice_paise,tds_section,tds_rate_percent,tds_paise,retention_percent,retention_paise,net_payable_paise,submitted_by_user_id)
 select $1,$2,(select id from boq_cost_heads where project_id=$2 order by revised_budget_paise desc limit 1),$3,'BILL-'||n,'Test',100,18,'INTRA_STATE',9,9,18,118,'NONE',0,0,5,5,113,$4 from generate_series(1,2) n returning id`,
      [...ids, vendor, maker],
    )
  ).rows.map((r) => r.id);
  const requests = (
    await db.query(
      "insert into purchase_requests(company_id,project_id,title,requested_by) select $1,$2,'Steel '||n,auth.uid() from generate_series(1,2) n returning id",
      ids,
    )
  ).rows;
  for (const r of requests)
    await db.query("select decide_purchase_request($1,$2,'APPROVED')", [
      company,
      r.id,
    ]);
  await db.query("commit");
  for (const c of [a, b]) await c.query("set role authenticated");
  const approve = "select decide_payment_request($1,'APPROVED','Reviewed')";
  await race(approve, [bills[0]], [bills[0]], /not pending/);
  await a.query(approve, [bills[1]]);
  const pay = "select mark_payment_paid($1,$2,$3)";
  await assert.rejects(
    a.query(pay, [bills[0], "BANK01", 118]),
    /differs from invoice/,
  );
  await race(
    pay,
    [bills[0], "BANK01", 113],
    [bills[1], "bank01", 113],
    /company_payment_reference/,
  );
  await assert.rejects(b.query(pay, [bills[0], "BANK02", 113]), /not approved/);
  assert.deepEqual(
    await one(
      "select count(*)::int as n,sum(transferred_paise)::int as total from payment_requests where status='PAID'",
    ),
    { n: 1, total: 113 },
  );
  const issue = [...ids, item, "ISSUE", -7];
  await race(stock, issue, issue, /Insufficient stock/);
  assert.equal(
    (await one("select sum(quantity)::int as balance from stock_movements"))
      .balance,
    3,
  );
  const { id: task } = await one(
    "insert into project_tasks(company_id,project_id,title,owner_user_id,start_date,end_date,created_by) values($1,$2,'Resource test',auth.uid(),current_date,current_date+7,auth.uid()) returning id",
    ids,
  );
  const { id: worker } = await one(
    "insert into workers(company_id,project_id,code,name) values($1,$2,'W1','Test worker') returning id",
    ids,
  );
  const allocation = [...ids, task, worker];
  await race(
    "select allocate_hours($1,$2,$3,$4,null,current_date,6,false)",
    allocation,
    allocation,
    /Insufficient working capacity/,
  );
  const { id: location } = await one(
    "insert into site_locations(company_id,project_id,tower) values($1,$2,'Tower A') returning id",
    ids,
  );
  await db.query(
    "insert into activity_scopes(company_id,project_id,task_id,location_id,head_id,planned_qty,uom,checklist) values($1,$2,$3,$4,(select id from boq_cost_heads where project_id=$2 limit 1),10,'m',array['Length'])",
    [...ids, task, location],
  );
  const measure = [...ids, task];
  await race(
    "insert into site_measurements(company_id,project_id,task_id,quantity,work_date,note) values($1,$2,$3,6,current_date-1,'Measured')",
    measure,
    measure,
    /Quantity exceeds/,
  );
  assert.equal(
    (await one("select sum(quantity)::int as n from site_measurements")).n,
    6,
  );
  const orders = requests.map((r, i) => [
    ...ids,
    r.id,
    vendor,
    "PO-" + i,
    60000,
  ]);
  await race(
    "select issue_purchase_order($1,$2,$3,$4,$5,$6)",
    orders[0],
    orders[1],
    /exceed the project budget/,
  );
  assert.equal(
    (
      await one(
        "select sum(amount_paise)::int as committed from purchase_orders",
      )
    ).committed,
    60000,
  );
}
run()
  .catch((e) => {
    console.error(e.message, e.detail);
    process.exitCode = 1;
  })
  .finally(() => Promise.all(clients.map((c) => c.end())));
