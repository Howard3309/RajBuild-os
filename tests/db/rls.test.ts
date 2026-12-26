import { describe, it, expect, beforeAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { PERMISSION_DEFS, ROLE_KEYS, ROLE_TEMPLATES } from "@/lib/permissions";

const migrationsDir = path.resolve(__dirname, "../../supabase/migrations");

// Minimal stand-in for Supabase's auth schema and roles so the real migrations run unmodified.
const authStub = readFileSync(path.join(__dirname,"auth-stub.sql"),"utf8");

const existingLogin = "00000000-0000-0000-0000-0000000000e1";
const ids = {
  ownerA: "00000000-0000-0000-0000-0000000000a1",
  adminA: "00000000-0000-0000-0000-0000000000a2",
  engA: "00000000-0000-0000-0000-0000000000a3",
  ownerB: "00000000-0000-0000-0000-0000000000b1",
  newbie: "00000000-0000-0000-0000-0000000000c1",
};

let db: PGlite;
let companyA: string, companyB: string, projA1: string, projA2: string, projB1: string;
const role: Record<string, string> = {};

async function as(user: string | null, email = "") {
  await db.exec("reset role");
  await db.exec(`select set_config('request.jwt.claim.sub', '${user ?? ""}', false), set_config('request.jwt.claim.email', '${email}', false)`);
  await db.exec("set role authenticated");
}
const admin = async () => db.exec("reset role");
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
async function fails(sql: string, params: unknown[] = []) {
  try { await db.query(sql, params); } catch (e) { return String((e as Error).message); }
  return null;
}
async function failsInTransaction(sql: string, params: unknown[] = []) {
  await db.exec("savepoint expected_failure");
  const error = await fails(sql, params);
  await db.exec("rollback to savepoint expected_failure");
  await db.exec("release savepoint expected_failure");
  return error;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(authStub);
  await db.query("insert into auth.users(id,email) values ($1,$2)", [existingLogin, "existing@example.test"]);
  for (const f of readdirSync(migrationsDir).filter((n) => n.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(path.join(migrationsDir, f), "utf8"));
  }
  const emails: Record<string, string> = { ownerA: "owner@a.test", adminA: "admin@a.test", engA: "eng@a.test", ownerB: "owner@b.test", newbie: "new@a.test" };
  for (const [k, id] of Object.entries(ids)) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, emails[k]]);
  for (const r of await rows<{ id: string; key: string }>("select id, key from roles where company_id is null")) role[r.key] = r.id;

  await as(ids.ownerA, "owner@a.test");
  companyA = (await rows<{ create_company: string }>("select create_company('Company A') as create_company"))[0].create_company;
  await as(ids.ownerB, "owner@b.test");
  companyB = (await rows<{ create_company: string }>("select create_company('Company B') as create_company"))[0].create_company;
  await as(ids.ownerB, "owner@b.test");
  projB1 = (await rows<{ id: string }>("insert into projects (company_id, code, name) values ($1, 'B-1', 'B Tower') returning id", [companyB]))[0].id;

  await as(ids.ownerA, "owner@a.test");
  projA1 = (await rows<{ id: string }>("insert into projects (company_id, code, name) values ($1, 'A-1', 'A Heights') returning id", [companyA]))[0].id;
  projA2 = (await rows<{ id: string }>("insert into projects (company_id, code, name) values ($1, 'A-2', 'A Orchid') returning id", [companyA]))[0].id;
  await db.query("insert into memberships (company_id, user_id, role_id) values ($1, $2, $3), ($1, $4, $5)", [companyA, ids.adminA, role.system_administrator, ids.engA, role.project_member]);
  await db.query("insert into project_members (company_id, project_id, user_id, role_id) values ($1, $2, $3, $4)", [companyA, projA1, ids.engA, role.site_engineer]);
});

describe("seed parity", () => {
  it("SQL seed matches src/lib/permissions.ts exactly", async () => {
    await admin();
    const perms = await rows<{ key: string; scope: string }>("select key, scope from permissions order by key");
    expect(perms.map((p) => `${p.key}:${p.scope}`)).toEqual(PERMISSION_DEFS.map((p) => `${p.key}:${p.scope}`).sort());
    for (const k of ROLE_KEYS) {
      const got = (await rows<{ permission_key: string }>("select permission_key from role_permissions rp join roles r on r.id = rp.role_id where r.company_id is null and r.key = $1 order by 1", [k])).map((r) => r.permission_key);
      expect(got, k).toEqual([...ROLE_TEMPLATES[k].permissions].sort());
    }
  });
});

describe("tenant isolation", () => {
  it("owner A sees only company A data", async () => {
    await as(ids.ownerA);
    expect((await rows("select id from companies")).map((r) => (r as { id: string }).id)).toEqual([companyA]);
    expect((await rows<{ code: string }>("select code from projects order by code")).map((r) => r.code)).toEqual(["A-1", "A-2"]);
    expect((await rows("select 1 from memberships where company_id = $1", [companyB])).length).toBe(0);
    expect((await rows("select 1 from audit_logs where company_id = $1", [companyB])).length).toBe(0);
  });
  it("owner A cannot create projects or members in company B", async () => {
    await as(ids.ownerA);
    expect(await fails("insert into projects (company_id, code, name) values ($1, 'X-1', 'Intruder')", [companyB])).toMatch(/row-level security/);
    expect(await fails("insert into memberships (company_id, user_id, role_id) values ($1, $2, $3)", [companyB, ids.newbie, role.accountant])).toMatch(/row-level security/);
  });
  it("owner A cannot modify or move company B rows", async () => {
    await as(ids.ownerA);
    expect((await db.query("update projects set name = 'pwned' where id = $1", [projB1])).affectedRows).toBe(0);
    expect(await fails("update projects set company_id = $1 where id = $2", [companyB, projA1])).toMatch(/company_id cannot be changed/);
    expect((await db.query("update companies set name = 'pwned' where id = $1", [companyB])).affectedRows).toBe(0);
  });
  it("a user with no membership sees nothing", async () => {
    await as(ids.newbie);
    for (const t of ["companies", "projects", "memberships", "project_members", "invitations", "audit_logs"]) {
      expect((await rows(`select 1 from ${t}`)).length, t).toBe(0);
    }
  });
  it("anonymous users cannot read anything", async () => {
    await admin();
    await db.exec("set role anon");
    expect(await fails("select 1 from projects")).toMatch(/permission denied/);
  });
});

describe("project-scoped access", () => {
  it("site engineer sees only the assigned project", async () => {
    await as(ids.engA);
    expect((await rows<{ code: string }>("select code from projects")).map((r) => r.code)).toEqual(["A-1"]);
  });
  it("site engineer cannot edit the project or invite people", async () => {
    await as(ids.engA);
    expect((await db.query("update projects set name = 'x' where id = $1", [projA1])).affectedRows).toBe(0);
    expect(await fails("insert into invitations (company_id, email, role_id, token_hash, invited_by) values ($1, 'a@b.c', $2, 'h1', $3)", [companyA, role.accountant, ids.engA])).toMatch(/row-level security/);
  });
  it("a project role never confers company-scope permissions", async () => {
    await as(ids.engA);
    const [r] = await rows<{ c: boolean; p: boolean }>("select has_permission($1, null, 'members.manage') as c, has_permission($1, $2, 'tasks.manage') as p", [companyA, projA1]);
    expect(r).toEqual({ c: false, p: true });
    const [other] = await rows<{ p: boolean }>("select has_permission($1, $2, 'tasks.manage') as p", [companyA, projA2]);
    expect(other.p).toBe(false);
  });
});

describe("privilege escalation", () => {
  it("employees cannot change their own role", async () => {
    await as(ids.engA);
    expect((await db.query("update memberships set role_id = $1 where user_id = $2", [role.owner, ids.engA])).affectedRows).toBe(0);
    expect(await fails("insert into project_members (company_id, project_id, user_id, role_id) values ($1, $2, $3, $4)", [companyA, projA2, ids.engA, role.project_manager])).toMatch(/row-level security/);
  });
  it("administrator cannot grant the owner role or edit their own role", async () => {
    await as(ids.adminA);
    expect(await fails("update memberships set role_id = $1 where user_id = $2", [role.owner, ids.engA])).toMatch(/row-level security/);
    expect((await db.query("update memberships set role_id = $1 where user_id = $2", [role.owner, ids.adminA])).affectedRows).toBe(0);
    expect(await fails("insert into invitations (company_id, email, role_id, token_hash, invited_by) values ($1, 'x@y.z', $2, 'h2', $3)", [companyA, role.owner, ids.adminA])).toMatch(/row-level security/);
  });
  it("administrator cannot create or edit company roles", async () => {
    await as(ids.adminA);
    expect(await fails("insert into roles (company_id, key, name) values ($1, 'custom', 'Custom')", [companyA])).toMatch(/row-level security/);
  });
  it("system roles cannot be modified by anyone", async () => {
    await as(ids.ownerA);
    expect((await db.query("update roles set name = 'x' where company_id is null")).affectedRows).toBe(0);
    expect((await db.query("delete from role_permissions where role_id = $1", [role.owner])).affectedRows).toBe(0);
  });
});

describe("invitations", () => {
  const token = "tok_test_1234567890";
  it("administrator invites; token is stored only as a hash", async () => {
    await as(ids.adminA);
    const hash = (await rows<{ h: string }>("select encode(sha256(convert_to($1, 'UTF8')), 'hex') as h", [token]))[0].h;
    await db.query("insert into invitations (company_id, email, role_id, project_grants, token_hash, invited_by) values ($1, 'new@a.test', $2, $3, $4, $5)",
      [companyA, role.project_member, JSON.stringify([{ project_id: projA2, role_id: role.store_manager }]), hash, ids.adminA]);
    expect((await rows("select 1 from invitations where token_hash = $1", [token])).length).toBe(0);
  });
  it("wrong email cannot accept", async () => {
    await as(ids.ownerB, "owner@b.test");
    expect(await fails("select accept_invitation($1)", [token])).toMatch(/different email/);
  });
  it("invited user accepts and receives exactly the granted access", async () => {
    await as(ids.newbie, "new@a.test");
    await db.query("select accept_invitation($1)", [token]);
    expect((await rows<{ code: string }>("select code from projects")).map((r) => r.code)).toEqual(["A-2"]);
    expect(await fails("select accept_invitation($1)", [token])).toMatch(/invalid or expired/);
  });
});

describe("audit log", () => {
  it("records actor and changes, and is append-only", async () => {
    await as(ids.ownerA);
    const log = await rows<{ action: string; table_name: string; actor_id: string }>("select action, table_name, actor_id from audit_logs where company_id = $1 and table_name = 'project_members'", [companyA]);
    expect(log.length).toBeGreaterThan(0);
    expect(log.every((l) => l.actor_id === ids.ownerA || l.actor_id === ids.newbie)).toBe(true);
    expect(await fails("update audit_logs set action = 'x'")).toMatch(/permission denied/);
    await admin();
    expect(await fails("delete from audit_logs")).toMatch(/append-only/);
  });
  it("engineers cannot read the audit log; invitation tokens never appear in it", async () => {
    await as(ids.engA);
    expect((await rows("select 1 from audit_logs")).length).toBe(0);
    await admin();
    expect(JSON.stringify(await rows("select new_data from audit_logs where table_name = 'invitations'"))).not.toContain("token_hash");
  });
});

describe("Module 01 project management", () => {
  it("project milestones are tenant-bound and duplicate names are prevented", async () => {
    await as(ids.ownerA);
    await db.query("insert into project_milestones (company_id, project_id, name, status, created_by) values ($1, $2, 'Foundation complete', 'planned', $3)", [companyA, projA1, ids.ownerA]);
    expect(await fails("insert into project_milestones (company_id, project_id, name, created_by) values ($1, $2, 'Foundation complete', $3)", [companyA, projA1, ids.ownerA])).toMatch(/duplicate key|project_milestones_project_id_name_key/);
    expect(await fails("insert into project_milestones (company_id, project_id, name, created_by) values ($1, $2, 'Cross-tenant milestone', $3)", [companyB, projA1, ids.ownerA])).toMatch(/row-level security|foreign key|composite key/);
  });

  it("engineers cannot manage milestones or document references", async () => {
    await as(ids.engA);
    expect(await fails("insert into project_milestones (company_id, project_id, name, created_by) values ($1, $2, 'Unauthorised milestone', $3)", [companyA, projA1, ids.engA])).toMatch(/row-level security/);
    expect(await fails("insert into project_documents (company_id, project_id, title, document_type, external_url, uploaded_by) values ($1, $2, 'Unauthorised drawing', 'drawing', 'https://example.test/drawing.pdf', $3)", [companyA, projA1, ids.engA])).toMatch(/row-level security/);
  });

  it("document records require a single external or stored-file source", async () => {
    await as(ids.ownerA);
    expect(await fails("insert into project_documents (company_id, project_id, title, uploaded_by) values ($1, $2, 'Missing source', $3)", [companyA, projA1, ids.ownerA])).toMatch(/project_documents/);
  });

  it("project team assignment is unique and cannot mix companies", async () => {
    await as(ids.ownerA);
    await db.query("insert into project_members (company_id, project_id, user_id, role_id) values ($1, $2, $3, $4)", [companyA, projA2, ids.adminA, role.project_manager]);
    expect(await fails("insert into project_members (company_id, project_id, user_id, role_id) values ($1, $2, $3, $4)", [companyA, projA2, ids.adminA, role.project_manager])).toMatch(/duplicate key|project_members_project_id_user_id_key/);
    expect(await fails("insert into project_members (company_id, project_id, user_id, role_id) values ($1, $2, $3, $4)", [companyB, projA1, ids.ownerA, role.project_manager])).toMatch(/row-level security|foreign key|composite key/);
  });

  it("project activity is visible only to users with project access", async () => {
    await as(ids.ownerA);
    await db.query("insert into project_activity (company_id, project_id, actor_id, action, summary) values ($1, $2, $3, 'project_updated', 'Updated test project')", [companyA, projA1, ids.ownerA]);
    await as(ids.engA);
    expect((await rows("select 1 from project_activity where project_id = $1", [projA1])).length).toBe(1);
    expect((await rows("select 1 from project_activity where project_id = $1", [projA2])).length).toBe(0);
  });

  it("anon role cannot execute has_permission()", async () => {
    await admin();
    const [privilege] = await rows<{ execute: boolean }>("select has_function_privilege('anon', 'public.has_permission(uuid,uuid,text)', 'execute') as execute");
    expect(privilege.execute).toBe(false);
  });
});

describe("construction financial workflows", () => {
  it("baseline BOQ and Indian vendor records are tenant-bound", async () => {
    await as(ids.ownerA);
    await db.query("insert into vendors (company_id,name,trade_category,gstin,state_code,state_name,contractor_type,default_tds_section) values ($1,'Kutch TMT & Structural Steel Mills','Steel supplier','27AABCK1234F1Z1','27','Maharashtra','COMPANY_FIRM','194C_COMPANY')", [companyA]);
    await admin();
    await db.query("insert into boq_cost_heads (company_id,project_id,cost_code,title,original_budget_paise,revised_budget_paise) values ($1,$2,'TEST-01','Civil and RCC',100000000,100000000)", [companyA, projA1]);
    await as(ids.ownerA);
    expect((await rows("select 1 from vendors where company_id=$1",[companyA])).length).toBe(1);
  });

  it("payment and budget workflows enforce maker-checker separation", async () => {
    await as(ids.ownerA);
    const [vendor] = await rows<{ id:string }>("select id from vendors where company_id=$1 limit 1",[companyA]);
    const [head] = await rows<{ id:string }>("select id from boq_cost_heads where company_id=$1 and project_id=$2 limit 1",[companyA,projA1]);
    const [payment] = await rows<{ id:string }>(`insert into payment_requests (
      company_id,project_id,cost_head_id,vendor_id,bill_number,work_description,taxable_paise,gst_rate_percent,
      supply_type,cgst_paise,sgst_paise,igst_paise,total_gst_paise,gross_invoice_paise,
      tds_section,tds_rate_percent,tds_paise,retention_percent,retention_paise,net_payable_paise,submitted_by_user_id
    ) values ($1,$2,$3,$4,'RA-MAKER-01','RCC slab',100000000,18,'INTRA_STATE',9000000,9000000,0,18000000,118000000,
      '194C_COMPANY',2,2000000,5,5000000,111000000,$5) returning id`,[companyA,projA1,head.id,vendor.id,ids.ownerA]);
    expect(await fails("select decide_payment_request($1,'APPROVED','Peer review note')",[payment.id])).toMatch(/maker-checker/);

    const [revision] = await rows<{ id:string }>(`insert into budget_revisions (
      company_id,project_id,cost_head_id,revision_number,delta_paise,justification,submitted_by_user_id
    ) values ($1,$2,$3,'BCR-MAKER-001',5000000,'Additional MEP scope',$4) returning id`,
    [companyA,projA1,head.id,ids.ownerA]);
    expect(await fails("select decide_budget_revision($1,'APPROVED','Peer approval note')",[revision.id])).toMatch(/maker-checker/);
  });

  it("site engineer can log DPR only on assigned project", async () => {
    await as(ids.engA);
    expect(await fails(`insert into site_dprs (
      company_id,project_id,report_date,weather,skilled_labour_count,unskilled_labour_count,
      concrete_poured_cum,steel_consumed_mt,milestone_summary,safety_incident_count,logged_by_user_id
    ) values ($1,$2,'2026-12-15','CLEAR',72,96,110.5,14.5,'Tower slab progress',0,$3)`,
    [companyA,projA2,ids.engA])).toMatch(/row-level security/);
  });
});

describe("operational modules", () => {
  it("purchase requests remain tenant and project isolated", async () => {
    await as(ids.ownerA);
    await db.query("insert into purchase_requests (company_id,project_id,request_number,title,requested_by) values ($1,$2,'PR-0001','RMC materials',$3)", [companyA,projA1,ids.ownerA]);
    expect((await rows("select 1 from purchase_requests where company_id=$1",[companyA])).length).toBe(1);
    await as(ids.ownerB);
    expect((await rows("select 1 from purchase_requests")).length).toBe(0);
  });

  it("inventory is isolated by project and company", async () => {
    await as(ids.ownerA);
    await db.query("insert into inventory_items (company_id,project_id,sku,name,unit,reorder_level) values ($1,$2,'RMC-01','Ready-mix concrete','m3',20)", [companyA,projA1]);
    await as(ids.engA);
    expect(await fails("insert into inventory_items (company_id,project_id,sku,name,unit) values ($1,$2,'CEMENT-01','Cement','bags')",[companyA,projA1])).toMatch(/row-level security/);
  });

  it("labour attendance and notifications remain user or project scoped", async () => {
    await as(ids.ownerA);
    await db.query("insert into workers(company_id,project_id,code,name) values($1,$2,'RK1','Ravi Kumar'),($1,$2,'RK2','Ravi Kumar')",[companyA,projA1]);
    await db.query(`insert into labour_attendance (company_id,project_id,attendance_date,worker_id,worker_name,worker_type,present,overtime_hours,overtime_paise,wage_rate_paise,logged_by)
      select company_id,project_id,'2026-12-15',id,name,'SKILLED',true,2,25000,180000,auth.uid() from workers where project_id=$1`, [projA1]);
    const entries=await rows<{id:string;earned_paise:number}>("select id,earned_paise from labour_costs where project_id=$1",[projA1]);
    expect(entries.map(e=>e.earned_paise)).toEqual([205000,205000]);
    const args=[entries[0].id];
    for (const change of ["present=false","overtime_hours=25","overtime_paise=0","overtime_hours='NaN'"]) {
      expect(await fails("update labour_attendance set "+change+" where id=$1",args)).toMatch(/valid_overtime/);
    }
    const wage=`insert into wage_entries(company_id,project_id,attendance_id,period_start,period_end,gross_paise,net_paise)
      select company_id,project_id,id,attendance_date,attendance_date,$2,$2 from labour_attendance where id=$1`;
    expect(await fails(wage,[...args,180000])).toMatch(/does not match/);
    await db.query(wage,[...args,205000]);
    expect(await fails(wage,[...args,205000])).toMatch(/one_daily_wage/);
    expect(await fails("update labour_attendance set wage_rate_paise=1 where id=$1",args)).toMatch(/locked/);
    expect(await rows("select reconciliation from labour_costs where id=$1",args)).toEqual([{reconciliation:"MATCHED"}]);
    await as(ids.ownerB);
    expect((await rows("select 1 from labour_attendance")).length).toBe(0);
    expect((await rows("select 1 from notifications")).length).toBe(0);
  });
});

describe("hosted project setup", () => {
  it("gives a pre-existing login a profile and lets it create its first workspace", async () => {
    await as(existingLogin);
    expect(await rows("select id from profiles")).toEqual([{ id: existingLogin }]);
    expect(await rows("select id from memberships")).toHaveLength(0);
    expect(await rows("select id from project_members")).toHaveLength(0);
    await db.query("select create_first_company('New workspace', null, null, null, null, null)");
    expect(await rows("select r.key from memberships m join roles r on r.id=m.role_id join companies c on c.id=m.company_id where m.user_id=auth.uid() and m.status='active'")).toEqual([{ key: "owner" }]);
    expect(await rows("select id, code, name, location, status, start_date, target_end_date, contract_value_paise, progress_pct, rera_number, state_code, state_name, project_type from project_register($1)", [companyA])).toHaveLength(0);
  });
  it("keeps files private to the project and denies another company's owner", async () => {
    await as(ids.ownerA);
    const key = [companyA, projA1, "proof.pdf"].join("/");
    await db.query("insert into storage.objects(id,bucket_id,name) values (gen_random_uuid(),'project-documents',$1)", [key]);
    expect(await rows("select name from storage.objects")).toEqual([{ name: key }]);
    await as(ids.ownerB);
    expect(await rows("select name from storage.objects")).toHaveLength(0);
    expect(await fails("insert into storage.objects(id,bucket_id,name) values (gen_random_uuid(),'project-documents',$1)", [key])).toMatch(/row-level security/);
  });
  it("does not inherit public API rights that are absent from the app grants", async () => {
    await admin();
    expect(await rows("select has_table_privilege('anon','public.memberships','SELECT') as read_grants, has_table_privilege('authenticated','public.memberships','TRUNCATE') as truncate_grants, has_function_privilege('authenticated','public.notify_user(uuid,uuid,text,text,text)','EXECUTE') as notify")).toEqual([{read_grants:false, truncate_grants:false, notify:false}]);
  });
});

describe("stock availability", () => {
  it("allows exact depletion but rejects excess issues and negative corrections", async () => {
    await as(ids.ownerA);
    const [item] = await rows<{id:string}>(`insert into inventory_items
      (company_id,project_id,sku,name,unit) values ($1,$2,'CEM','Cement','bag') returning id`, [companyA,projA1]);
    const sql = `insert into stock_movements(company_id,project_id,item_id,actor_id,movement_type,quantity)
      values ($1,$2,$3,$4,$5,$6)`;
    const args = [companyA,projA1,item.id,ids.ownerA];
    await db.query(sql,[...args,"RECEIPT",10]);
    expect(await fails(sql,[...args,"ISSUE",-11])).toMatch(/Insufficient stock/);
    await db.query(sql,[...args,"ISSUE",-10]);
    expect(await fails(sql,[...args,"ADJUSTMENT",-1])).toMatch(/Insufficient stock/);
    await db.query(sql,[...args,"ADJUSTMENT",2.375]);
    expect(await rows("select balance::text::float8 as balance from inventory_balances where id=$1",[item.id])).toEqual([{balance:2.375}]);
    expect(await fails("update stock_movements set quantity=1")).toMatch(/permission denied/);
  });
});

describe("task planning and schedule approvals", () => {
  it("limits hierarchy to two levels and rolls parent progress up by subtask duration", async () => {
    await as(ids.ownerA);
    await db.exec("begin");
    try {
      const [parent] = await rows<{ id: string }>(`insert into project_tasks
        (company_id,project_id,title,owner_user_id,start_date,end_date,created_by)
        values ($1,$2,'Structure',$3,'2027-01-01','2027-01-20',$3) returning id`, [companyA, projA1, ids.ownerA]);
      await db.query(`insert into project_tasks
        (company_id,project_id,parent_task_id,title,owner_user_id,start_date,end_date,status,progress_pct,created_by)
        values ($1,$2,$3,'Short completed task',$4,'2027-01-01','2027-01-02','completed',100,$4),
          ($1,$2,$3,'Long planned task',$4,'2027-01-03','2027-01-08','planned',0,$4)`,
      [companyA, projA1, parent.id, ids.ownerA]);
      expect(await rows("select progress_pct,status from project_tasks where id=$1", [parent.id]))
        .toEqual([{ progress_pct: 25, status: "in_progress" }]);
      const [child] = await rows<{ id: string }>("select id from project_tasks where parent_task_id=$1 limit 1", [parent.id]);
      expect(await failsInTransaction(`insert into project_tasks
        (company_id,project_id,parent_task_id,title,owner_user_id,start_date,end_date,created_by)
        values ($1,$2,$3,'Nested child',$4,'2027-01-01','2027-01-01',$4)`,
      [companyA, projA1, child.id, ids.ownerA])).toMatch(/row-level security|Subtasks cannot have subtasks/);
    } finally {
      await db.exec("rollback");
    }
  });

  it("rejects dependency cycles and dependencies that start before predecessor completion", async () => {
    await as(ids.ownerA);
    await db.exec("begin");
    try {
      const [first, second, third, invalid] = await rows<{ id: string }>(`insert into project_tasks
        (company_id,project_id,title,owner_user_id,start_date,end_date,created_by)
        values ($1,$2,'Dependency A',$3,'2027-02-01','2027-02-03',$3),
          ($1,$2,'Dependency B',$3,'2027-02-04','2027-02-06',$3),
          ($1,$2,'Dependency C',$3,'2027-02-07','2027-02-09',$3),
          ($1,$2,'Overlapping task',$3,'2027-02-06','2027-02-09',$3) returning id`,
      [companyA, projA1, ids.ownerA]);
      await db.query(`insert into task_dependencies(company_id,project_id,task_id,depends_on_task_id,created_by)
        values ($1,$2,$3,$4,$5)`, [companyA, projA1, second.id, first.id, ids.ownerA]);
      expect(await failsInTransaction(`insert into task_dependencies(company_id,project_id,task_id,depends_on_task_id,created_by)
        values ($1,$2,$3,$4,$5)`, [companyA, projA1, first.id, second.id, ids.ownerA])).toMatch(/cycle/);
      expect(await failsInTransaction(`insert into task_dependencies(company_id,project_id,task_id,depends_on_task_id,created_by)
        values ($1,$2,$3,$4,$5)`, [companyA, projA1, invalid.id, second.id, ids.ownerA])).toMatch(/must start after/);
      expect(await failsInTransaction(`insert into task_dependencies(company_id,project_id,task_id,depends_on_task_id,created_by)
        values ($1,$2,$3,$4,$5)`, [companyA, projA1, third.id, second.id, ids.ownerA])).toBeNull();
    } finally {
      await db.exec("rollback");
    }
  });

  it("only a project manager can submit and only a company owner can atomically approve dates", async () => {
    await as(ids.ownerA);
    await db.exec("begin");
    try {
      await db.query("insert into project_members(company_id,project_id,user_id,role_id) values ($1,$2,$3,$4)",
        [companyA, projA1, ids.adminA, role.project_manager]);
      const [first, second] = await rows<{ id: string }>(`insert into project_tasks
        (company_id,project_id,title,owner_user_id,start_date,end_date,created_by)
        values ($1,$2,'Proposal source',$3,'2027-03-01','2027-03-03',$3),
          ($1,$2,'Proposal dependent',$3,'2027-03-04','2027-03-06',$3) returning id`,
      [companyA, projA1, ids.ownerA]);
      await db.query(`insert into task_dependencies(company_id,project_id,task_id,depends_on_task_id,created_by)
        values ($1,$2,$3,$4,$5)`, [companyA, projA1, second.id, first.id, ids.ownerA]);
      expect(await failsInTransaction("update project_tasks set end_date='2027-03-05' where id=$1", [first.id])).toMatch(/permission denied/);

      const changes = [
        { task_id: first.id, old_start: "2027-03-01", old_end: "2027-03-03", new_start: "2027-03-01", new_end: "2027-03-05" },
        { task_id: second.id, old_start: "2027-03-04", old_end: "2027-03-06", new_start: "2027-03-06", new_end: "2027-03-08" },
      ];
      await as(ids.adminA);
      await db.query(`insert into task_schedule_proposals
        (company_id,project_id,submitted_by,source_task_id,proposed_finish,reason,changes)
        values ($1,$2,$3,$4,'2027-03-05','Supplier delay',$5)`,
      [companyA, projA1, ids.adminA, first.id, JSON.stringify(changes)]);
      const [proposal] = await rows<{ id: string }>("select id from task_schedule_proposals where source_task_id=$1", [first.id]);
      await as(ids.engA);
      expect(await failsInTransaction(`insert into task_schedule_proposals
        (company_id,project_id,submitted_by,source_task_id,proposed_finish,reason,changes)
        values ($1,$2,$3,$4,'2027-03-07','Engineer delay',$5)`,
      [companyA, projA1, ids.engA, second.id, JSON.stringify([
        { task_id: second.id, old_start: "2027-03-04", old_end: "2027-03-06", new_start: "2027-03-04", new_end: "2027-03-07" },
      ])])).toMatch(/row-level security/);
      await as(ids.adminA);
      expect(await failsInTransaction("select decide_task_schedule_proposal($1,'approved','')", [proposal.id])).toMatch(/Only a company owner/);
      await as(ids.ownerA);
      await db.query("select decide_task_schedule_proposal($1,'approved','Approved')", [proposal.id]);
      expect(await rows("select start_date::text,end_date::text from project_tasks where id in ($1,$2) order by start_date",
        [first.id, second.id])).toEqual([
        { start_date: "2027-03-01", end_date: "2027-03-05" },
        { start_date: "2027-03-06", end_date: "2027-03-08" },
      ]);
      expect((await rows("select action from audit_logs where table_name='task_schedule_proposals' and record_id=$1", [proposal.id]))
        .some((row) => (row as { action: string }).action === "schedule_approved")).toBe(true);

      const [late, downstream] = await rows<{ id: string }>(`insert into project_tasks
        (company_id,project_id,title,owner_user_id,start_date,end_date,created_by)
        values ($1,$2,'Atomic source',$3,'2027-04-01','2027-04-03',$3),
          ($1,$2,'Atomic dependent',$3,'2027-04-04','2027-04-06',$3) returning id`,
      [companyA, projA1, ids.ownerA]);
      await db.query(`insert into task_dependencies(company_id,project_id,task_id,depends_on_task_id,created_by)
        values ($1,$2,$3,$4,$5)`, [companyA, projA1, downstream.id, late.id, ids.ownerA]);
      await as(ids.adminA);
      await db.query(`insert into task_schedule_proposals
        (company_id,project_id,submitted_by,source_task_id,proposed_finish,reason,changes)
        values ($1,$2,$3,$4,'2027-04-05','Late delivery',$5)`,
      [companyA, projA1, ids.adminA, late.id, JSON.stringify([
        { task_id: late.id, old_start: "2027-04-01", old_end: "2027-04-03", new_start: "2027-04-01", new_end: "2027-04-05" },
      ])]);
      const [invalidProposal] = await rows<{ id: string }>("select id from task_schedule_proposals where source_task_id=$1", [late.id]);
      await as(ids.ownerA);
      expect(await failsInTransaction("select decide_task_schedule_proposal($1,'approved','')", [invalidProposal.id]))
        .toMatch(/violate a task dependency/);
      expect(await rows("select end_date::text from project_tasks where id=$1", [late.id]))
        .toEqual([{ end_date: "2027-04-03" }]);
      expect(await rows("select status from task_schedule_proposals where id=$1", [invalidProposal.id]))
        .toEqual([{ status: "pending" }]);

      const [rejectedTask] = await rows<{ id: string }>(`insert into project_tasks
        (company_id,project_id,title,owner_user_id,start_date,end_date,created_by)
        values ($1,$2,'Rejected proposal task',$3,'2027-05-01','2027-05-03',$3) returning id`,
      [companyA, projA1, ids.ownerA]);
      await as(ids.adminA);
      await db.query(`insert into task_schedule_proposals
        (company_id,project_id,submitted_by,source_task_id,proposed_finish,reason,changes)
        values ($1,$2,$3,$4,'2027-05-05','Crew unavailable',$5)`,
      [companyA, projA1, ids.adminA, rejectedTask.id, JSON.stringify([
        { task_id: rejectedTask.id, old_start: "2027-05-01", old_end: "2027-05-03", new_start: "2027-05-01", new_end: "2027-05-05" },
      ])]);
      const [rejectedProposal] = await rows<{ id: string }>("select id from task_schedule_proposals where source_task_id=$1", [rejectedTask.id]);
      await as(ids.ownerA);
      await db.query("select decide_task_schedule_proposal($1,'rejected','Keep the original plan')", [rejectedProposal.id]);
      expect(await rows("select end_date::text from project_tasks where id=$1", [rejectedTask.id]))
        .toEqual([{ end_date: "2027-05-03" }]);
      expect(await rows("select status from task_schedule_proposals where id=$1", [rejectedProposal.id]))
        .toEqual([{ status: "rejected" }]);
    } finally {
      await db.exec("rollback");
    }
  });
});

describe("task planning fixes", () => {
  it("rolls parent dates up, restricts planning and enforces completion order", async () => {
    await as(ids.ownerA);
    await db.exec("begin");
    try {
      const add = async (title: string, start: string, end: string, parent: string | null = null) =>
        (await rows<{ id: string }>(`insert into project_tasks
          (company_id,project_id,parent_task_id,title,owner_user_id,start_date,end_date,created_by)
          values ($1,$2,$3,$4,$5,$6,$7,$5) returning id`, [companyA, projA1, parent, title, ids.ownerA, start, end]))[0].id;
      const parent = await add("Foundation", "2027-06-01", "2027-06-02");
      const child = await add("Footings", "2027-06-01", "2027-06-10", parent);
      const next = await add("Structure", "2027-06-11", "2027-06-20");
      expect(await rows("select end_date::text from project_tasks where id=$1", [parent])).toEqual([{ end_date: "2027-06-10" }]);
      const link = "insert into task_dependencies(company_id,project_id,task_id,depends_on_task_id,created_by) values ($1,$2,$3,$4,$5)";
      await db.query(link, [companyA, projA1, next, parent, ids.ownerA]);
      expect(await failsInTransaction(`insert into project_tasks
        (company_id,project_id,parent_task_id,title,owner_user_id,start_date,end_date,created_by)
        values ($1,$2,$3,'Too long',$4,'2027-06-05','2027-06-15',$4)`, [companyA, projA1, parent, ids.ownerA])).toMatch(/break a dependency/);

      const update = "select update_project_task($1,$2,$3,$4,null,$5,$6,$7::smallint)";
      await as(ids.engA);
      expect(await failsInTransaction(update, [companyA, projA1, next, "Structure", ids.ownerA, "completed", 100])).toMatch(/earlier tasks/);
      expect(await failsInTransaction(update, [companyA, projA1, child, "Renamed", ids.ownerA, "in_progress", 10])).toMatch(/unavailable/);
      expect(await failsInTransaction(link, [companyA, projA1, next, child, ids.engA])).toMatch(/row-level security/);
      expect((await db.query("delete from task_dependencies where task_id=$1", [next])).affectedRows).toBe(0);
      await db.query(update, [companyA, projA1, child, "Footings", ids.ownerA, "completed", 100]);
      await db.query(update, [companyA, projA1, next, "Structure", ids.ownerA, "completed", 100]);
    } finally {
      await db.exec("rollback");
    }
  });
});

describe("controls and task gaps", () => {
  it("blocks overspend, direct budget edits and early close-out", async () => {
    await as(ids.ownerA);
    await db.exec("begin");
    try {
      const [p] = await rows<{ id: string }>(`insert into projects(company_id,code,name,contract_value_paise)
        values ($1,'CTL','Controls',100000) returning id`, [companyA]);
      expect(await failsInTransaction("update boq_cost_heads set revised_budget_paise=999999 where project_id=$1", [p.id])).toMatch(/permission denied/);
      await db.query("update projects set progress_pct=10 where id=$1", [p.id]);
      expect(await failsInTransaction("update projects set status='completed' where id=$1", [p.id])).toMatch(/progress must be 100 percent/);
      const [vendor] = await rows<{ id: string }>(`insert into vendors(company_id,name,trade_category,gstin,state_code,state_name,contractor_type,default_tds_section)
        values ($1,'Ctl vendor','Steel','27AABCC1111C1Z1','27','Maharashtra','COMPANY_FIRM','NONE') returning id`, [companyA]);
      const [request] = await rows<{ id: string }>(`insert into purchase_requests(company_id,project_id,request_number,title,requested_by)
        values ($1,$2,'x','Steel',$3) returning id`, [companyA, p.id, ids.ownerA]);
      await db.query("select decide_purchase_request($1,$2,'APPROVED')", [companyA, request.id]);
      const po = "select issue_purchase_order($1,$2,$3,$4,'PO-CTL',$5)";
      expect(await failsInTransaction(po, [companyA, p.id, request.id, vendor.id, 100001])).toMatch(/exceed the project budget/);
      expect(await failsInTransaction(po, [companyA, p.id, request.id, vendor.id, 100000])).toBeNull();

      await db.query(po,[companyA,p.id,request.id,vendor.id,60000]);
      const [contractor]=await rows<{id:string}>("insert into contractors(company_id,name,trade_category) values ($1,'Controls builder','Civil') returning id",[companyA]);
      const work = `insert into work_orders(company_id,project_id,contractor_id,work_order_number,title,contract_value_paise,status)
        values ($1,$2,$3,'W01','Foundation',$4,'ISSUED')`;
      const params=[companyA,p.id,contractor.id];
      expect(await failsInTransaction(work,[...params,40001])).toMatch(/exceed the project budget/);
      await db.query(work,[...params,40000]);
      expect(await rows("select entry->>'committed' as total from jsonb_array_elements(dashboard_finance($1)) entry where entry->>'id'=$2",[companyA,p.id])).toEqual([{total:"100000"}]);
      await admin();
      expect(await failsInTransaction("update boq_cost_heads set revised_budget_paise=revised_budget_paise-1 where project_id=$1 and revised_budget_paise>0",[p.id])).toMatch(/exceed the project budget/);
      await as(ids.ownerA);
      const [task] = await rows<{ id: string }>(`insert into project_tasks(company_id,project_id,title,owner_user_id,start_date,end_date,created_by)
        values ($1,$2,'Only task',$3,'2027-01-01','2027-01-10',$3) returning id`, [companyA, p.id, ids.ownerA]);
      expect(await failsInTransaction("update projects set status='completed' where id=$1", [p.id])).toMatch(/progress must be 100 percent/);

      const [m] = await rows<{ id: string }>("insert into project_milestones(company_id,project_id,name) values ($1,$2,'Slab') returning id", [companyA, p.id]);
      await db.query("select set_task_milestone($1,$2)", [task.id, m.id]);
      await db.query("select update_project_task($1,$2,$3,'Only task',null,$4,'in_progress',40::smallint)", [companyA, p.id, task.id, ids.ownerA]);
      expect(await rows("select status,progress_pct from project_milestones where id=$1", [m.id])).toEqual([{ status: "in_progress", progress_pct: 40 }]);
      await db.query("update projects set progress_pct=90 where id=$1", [p.id]);
      expect(await rows("select progress_pct from project_register($1) where id=$2", [companyA, p.id])).toEqual([{ progress_pct: 40 }]);

      await db.query("insert into project_members(company_id,project_id,user_id,role_id) values ($1,$2,$3,$4)",
        [companyA, p.id, ids.adminA, role.project_manager]);
      const proposalInsert = `insert into task_schedule_proposals(company_id,project_id,submitted_by,source_task_id,proposed_finish,reason,changes)
        values ($1,$2,$3,$4,'2027-01-12','Late steel',$5) returning id`;
      const proposalChanges = JSON.stringify([{
        task_id: task.id, old_start: "2027-01-01", old_end: "2027-01-10",
        new_start: "2027-01-01", new_end: "2027-01-12",
      }]);
      expect(await failsInTransaction(proposalInsert, [companyA, p.id, ids.ownerA, task.id, proposalChanges])).toMatch(/row-level security/);
      await as(ids.adminA);
      const [proposal] = await rows<{ id: string }>(proposalInsert, [companyA, p.id, ids.adminA, task.id, proposalChanges]);
      expect(await failsInTransaction("select decide_task_schedule_proposal($1,'approved','')", [proposal.id])).toMatch(/Only a company owner/);
      await admin();
      await db.query("update task_schedule_proposals set submitted_by=$1 where id=$2", [ids.ownerA, proposal.id]);
      await as(ids.ownerA);
      expect(await failsInTransaction("select decide_task_schedule_proposal($1,'approved','')", [proposal.id]))
        .toMatch(/submitter cannot decide/);
      await admin();
      await db.query("update task_schedule_proposals set submitted_by=$1 where id=$2", [ids.adminA, proposal.id]);
      await as(ids.ownerA);
      await db.query("select decide_task_schedule_proposal($1,'approved','')", [proposal.id]);
      await db.query("select correct_task_dates($1,'2027-01-02','2027-01-12')", [task.id]);
      await db.query("select update_project_task($1,$2,$3,'Only task',null,$4,'completed',100::smallint)", [companyA, p.id, task.id, ids.ownerA]);
      expect(await rows("select status from project_milestones where id=$1", [m.id])).toEqual([{ status: "completed" }]);
      await db.query("update projects set status='completed' where id=$1", [p.id]);
      expect(await failsInTransaction("select delete_project_task($1)", [task.id])).toMatch(/Reopen the project/);
      expect(await rows("select id from task_schedule_proposals where id=$1", [proposal.id])).toHaveLength(1);
    } finally {
      await db.exec("rollback");
    }
  });

  it("limits deletion by a project manager and alerts owners", async () => {
    await as(ids.ownerA);
    await db.exec("begin");
    try {
      await db.query("insert into project_members(company_id,project_id,user_id,role_id) values ($1,$2,$3,$4)",
        [companyA, projA1, ids.adminA, role.project_manager]);
      const [started, planned] = await rows<{ id: string }>(`insert into project_tasks(company_id,project_id,title,owner_user_id,start_date,end_date,status,progress_pct,created_by)
        values ($1,$2,'Started',$3,'2027-08-01','2027-08-03','in_progress',10,$3),($1,$2,'Planned',$3,'2027-08-04','2027-08-05','planned',0,$3) returning id`,
      [companyA, projA1, ids.ownerA]);
      await as(ids.adminA);
      expect(await failsInTransaction("select delete_project_task($1)", [started.id])).toMatch(/Only an owner/);
      expect(await failsInTransaction("select correct_task_dates($1,'2027-08-01','2027-08-09')", [started.id])).toMatch(/Only an owner/);
      await db.query(`insert into task_schedule_proposals(company_id,project_id,submitted_by,source_task_id,proposed_finish,reason,changes)
        values ($1,$2,$3,$4,'2027-08-09','Rain delay',$5)`, [companyA, projA1, ids.adminA, planned.id,
        JSON.stringify([{ task_id: planned.id, old_start: "2027-08-04", old_end: "2027-08-05", new_start: "2027-08-04", new_end: "2027-08-09" }])]);
      await as(ids.ownerA);
      const [parent] = await rows<{ id: string }>(`insert into project_tasks(company_id,project_id,title,owner_user_id,start_date,end_date,created_by)
        values ($1,$2,'Parent',$3,'2027-09-01','2027-09-02',$3) returning id`, [companyA, projA1, ids.ownerA]);
      await db.query(`insert into project_tasks(company_id,project_id,parent_task_id,title,owner_user_id,start_date,end_date,created_by)
        values ($1,$2,$3,'Child one',$4,'2027-09-01','2027-09-02',$4),($1,$2,$3,'Child two',$4,'2027-09-03','2027-09-04',$4)`, [companyA, projA1, parent.id, ids.ownerA]);
      await db.query("select delete_project_task($1)", [parent.id]);
      expect(await rows("select id from project_tasks where id=$1 or parent_task_id=$1", [parent.id])).toHaveLength(0);
      await as(ids.ownerA);
      expect(await rows("select title from notifications where user_id=$1 and body='Rain delay'", [ids.ownerA]))
        .toEqual([{ title: "Schedule change awaiting approval" }]);
      await as(ids.adminA);
      await db.query("select delete_project_task($1)", [planned.id]);
      expect(await rows("select status,decided_by from task_schedule_proposals where source_task_id=$1", [planned.id]))
        .toEqual([{ status: "cancelled", decided_by: ids.adminA }]);
      await as(ids.ownerA);
      await db.query("select delete_project_task($1)", [started.id]);
      expect(await rows("select progress_pct from projects where id=$1", [projA1])).toEqual([{ progress_pct: 0 }]);
    } finally {
      await db.exec("rollback");
    }
  });
});

describe("invoice integrity", () => {
  it("scopes numbers by vendor and April year, and verifies deductions and tax", async () => {
    await as(ids.ownerA);
    const [vendor] = await rows<{id:string}>(`insert into vendors
      (company_id,name,trade_category,gstin,state_code,state_name,contractor_type,default_tds_section)
      values ($1,'Second vendor','Steel','27AABCK1235F1Z1','27','Maharashtra','COMPANY_FIRM','NONE') returning id`, [companyA]);
    const [first] = await rows<{id:string}>("select id from vendors where company_id=$1 and id<>$2",[companyA,vendor.id]);
    await admin();
    const [head] = await rows<{id:string}>(`insert into boq_cost_heads
      (company_id,project_id,cost_code,title,original_budget_paise,revised_budget_paise)
      values ($1,$2,'TEST-02','Steel',100000,100000) returning id`,[companyA,projA2]);
    await as(ids.ownerA);
    const sql = `insert into payment_requests (
      company_id,project_id,cost_head_id,submitted_by_user_id,vendor_id,invoice_date,bill_number,
      work_description,taxable_paise,gst_rate_percent,supply_type,cgst_paise,sgst_paise,igst_paise,
      total_gst_paise,gross_invoice_paise,tds_section,tds_rate_percent,tds_paise,retention_percent,
      retention_paise,net_payable_paise)
      values ($1,$2,$3,$4,$5,$6,$7,'Steel',10000,18,'INTRA_STATE',900,900,0,1800,11800,
      '194C_COMPANY',2,200,5,500,11100)`;
    const args = [companyA,projA2,head.id,ids.ownerA];
    await db.query(sql,[...args,first.id,'2026-03-31','INV-01']);
    await db.query(sql,[...args,vendor.id,'2026-03-31','INV-01']);
    await db.query(sql,[...args,vendor.id,'2026-04-01','INV-01']);
    const duplicate = [...args,vendor.id,'2027-03-31',' inv-01 '];
    expect(await fails(sql,duplicate)).toMatch(/vendor_invoice_year/);
    const invalid = [...args,vendor.id,'2026-04-02','INV-02'];
    expect(await fails(sql.replace("10000,18","10000,12"),invalid)).toMatch(/bill_calculations/);
    expect(await fails(sql.replace("2,200,5","1,200,5"),invalid)).toMatch(/bill_calculations/);
    expect(await fails(sql.replace("5,500","6,500"),invalid)).toMatch(/bill_calculations/);
  });
});

describe("live dashboard", () => {
  const read = async () => (await rows<{items: {id:string;orders:string|null}[]}>(
    "select dashboard_finance($1) as items",[companyA]))[0].items;

  it("limits results to financially visible projects and companies", async () => {
    await as(ids.ownerB);
    expect(await read()).toEqual([]);
    await as(ids.engA);
    expect(await read()).toEqual([]);
    await as(ids.ownerA);
    expect(await rows("select has_function_privilege('anon','public.dashboard_finance(uuid)','execute') as allowed"))
      .toEqual([{allowed:false}]);
  });

  it("keeps bill states distinct and avoids multiplying totals across cost heads and orders", async () => {
    await admin();
    await db.exec("begin");
    try {
      const [project] = await rows<{id:string}>(`insert into projects(company_id,code,name,contract_value_paise)
        values ($1,'DASH','Dashboard test',120000) returning id`,[companyA]);
      const [vendor] = await rows<{id:string}>(`insert into vendors
        (company_id,name,trade_category,gstin,state_code,state_name,contractor_type,default_tds_section)
        values ($1,'Dash vendor','Steel','27AABCK1236F1Z1','27','Maharashtra','COMPANY_FIRM','NONE') returning id`,[companyA]);
      await db.query(`insert into payment_requests(company_id,project_id,cost_head_id,vendor_id,
        bill_number,work_description,taxable_paise,gst_rate_percent,supply_type,cgst_paise,sgst_paise,
        total_gst_paise,gross_invoice_paise,tds_section,tds_rate_percent,tds_paise,
        retention_percent,retention_paise,net_payable_paise,submitted_by_user_id,status,transferred_paise,paid_by_user_id,paid_at,utr_reference)
        select $1,$2,(select id from boq_cost_heads where project_id=$2 limit 1),$3,
        s,'Test',100*n,18,'INTRA_STATE',9*n,9*n,18*n,118*n,'NONE',0,0,5,5*n,113*n,$4,s,case when n=1 then 113 end,case when n=1 then $4::uuid end,case when n=1 then now() end,case when n=1 then 'DASH01' end
        from (values ('PAID',1),('APPROVED',2),('PENDING_APPROVAL',3),('REJECTED',4)) t(s,n)`,
        [companyA,project.id,vendor.id,ids.ownerA]);
      const [req] = await rows<{id:string}>(`insert into purchase_requests(company_id,project_id,title,requested_by)
        values ($1,$2,'Steel',$3) returning id`,[companyA,project.id,ids.ownerA]);
      await db.query(`insert into purchase_orders(company_id,project_id,request_id,vendor_id,po_number,amount_paise,status)
        values ($1,$2,$3,$4,'PO1',500,'ISSUED')`,[companyA,project.id,req.id,vendor.id]);
      await as(ids.ownerA);
      expect((await read()).find(r => r.id === project.id)).toMatchObject({
        budget:"120000",billed:"300",paid:"113",due:"226",pending:"339",orders:"500",
      });
      await admin();
      await db.query("insert into project_members(company_id,project_id,user_id,role_id) values ($1,$2,$3,$4)",
        [companyA,project.id,ids.engA,role.accountant]);
      await as(ids.engA);
      expect(await read()).toEqual([expect.objectContaining({id:project.id,orders:null,due:"226"})]);
    } finally { await db.exec("rollback"); }
  });
});

describe("project financial registers", () => {
  it("seeds a late contract once and preserves approved revisions on repricing", async () => {
    await as(ids.ownerA);
    await db.exec("begin");
    try {
      const [p] = await rows<{id:string}>("insert into projects(company_id,code,name) values ($1,'LATE','Late start') returning id",[companyA]);
      const edit = "update projects set contract_value_paise=$1 where id=$2 returning id";
      await db.query(edit,[0,p.id]);
      const totals = () => rows("select count(*)::int as heads,sum(original_budget_paise)::int as original,sum(revised_budget_paise)::int as revised from boq_register($1) where project_id=$2",[companyA,p.id]);
      expect(await totals()).toEqual([{heads:0,original:null,revised:null}]);
      await db.query(edit,[10001,p.id]);
      expect(await totals()).toEqual([{heads:3,original:10001,revised:10001}]);
      await db.query("insert into project_members(company_id,project_id,user_id,role_id) values ($1,$2,$3,$4)",[companyA,p.id,ids.adminA,role.project_manager]);
      await as(ids.adminA);
      const [revision] = await rows<{id:string}>(`insert into budget_revisions(company_id,project_id,cost_head_id,
        delta_paise,justification,submitted_by_user_id)
        select company_id,project_id,id,777,'Extra concrete',auth.uid() from boq_cost_heads where project_id=$1 limit 1 returning id`,[p.id]);
      await as(ids.ownerA);
      await db.query("select decide_budget_revision($1,'APPROVED','Approved extra work')",[revision.id]);
      for (const price of [10001,0,24000]) await db.query(edit,[price,p.id]);
      expect(await totals()).toEqual([{heads:3,original:10001,revised:10778}]);
      await admin();
      expect(await rows("select revised_budget_paise::int as revised from projects where id=$1",[p.id])).toEqual([{revised:10778}]);
    } finally { await db.exec("rollback"); }
  });

  it("separates contract, BOQ labels and history across mixed project roles", async () => {
    await as(ids.ownerA);
    await db.exec("begin");
    try {
      const [first,second] = await rows<{id:string}>(`insert into projects(company_id,code,name,contract_value_paise)
        values ($1,'REG1','Site one',85001),($1,'REG2','Site two',33000) returning id`,[companyA]);
      await db.query(`insert into project_members(company_id,project_id,user_id,role_id)
        values ($1,$2,$3,$4),($1,$5,$3,$6)`,[companyA,first.id,ids.adminA,role.site_engineer,second.id,role.project_manager]);
      const prices = () => rows("select contract_value_paise::int as price from project_register($1) where id in ($2,$3) order by code",[companyA,first.id,second.id]);
      expect(await prices()).toEqual([{price:85001},{price:33000}]);
      await as(ids.adminA);
      expect(await prices()).toEqual([{price:null},{price:33000}]);
      expect(await rows("select cost_code from boq_register($1) where project_id=$2 and original_budget_paise is null and revised_budget_paise is null and approved_amendments_paise is null",[companyA,first.id])).toHaveLength(3);
      expect(await rows("select id from boq_cost_heads where project_id=$1",[first.id])).toHaveLength(0);
      expect(await rows("select table_name from audit_logs where record_id=$1 or new_data->>'project_id'=$1::text",[first.id])).toEqual([{table_name:"project_members"}]);
      expect((await rows("select id from audit_register($1) where table_name='projects'",[companyA])).length).toBeGreaterThan(0);
      await as(ids.ownerB);
      expect(await prices()).toHaveLength(0);
      expect(await rows("select * from boq_register($1)",[companyA])).toHaveLength(0);
      expect(await rows("select * from audit_register($1)",[companyA])).toHaveLength(0);
    } finally { await db.exec("rollback"); }
  });

  it("limits direct project reads to non-financial columns", async () => {
    await as(ids.engA);
    for (const field of ["contract_value_paise","original_budget_paise","revised_budget_paise"]) {
      expect(await fails("select "+field+" from projects")).toMatch(/permission denied/);
    }
    expect(await rows("select id,name from projects")).toHaveLength(1);
    for (const fn of ["project_register","boq_register","audit_register"]) {
      expect(await rows("select has_function_privilege('anon',$1,'execute') as allowed",["public."+fn+"(uuid)"])).toEqual([{allowed:false}]);
    }
  });
});

describe("site monitoring", () => {
  it("prevents reversed milestone dates and invalid progress", async () => {
    await as(ids.ownerA);
    const sql = "insert into project_milestones(company_id,project_id,name,start_date,due_date,status,progress_pct) values ($1,$2,'Bad dates',$3,$4,'in_progress',$5)";
    expect(await fails(sql,[companyA,projA1,"2026-05-03","2026-05-02",10])).toMatch(/milestone_dates/);
    expect(await fails(sql,[companyA,projA1,"2026-05-03","2026-05-05",110])).toMatch(/progress_pct/);
  });
  it("allows a manager to schedule a team milestone and records completion", async () => {
    await as(ids.ownerA);
    await db.exec("begin");
    try {
      const [p] = await rows<{id:string}>("insert into projects(company_id,code,name) values ($1,'GAN','Timeline') returning id",[companyA]);
      await db.query("insert into project_members(company_id,project_id,user_id,role_id) values ($1,$2,$3,$4)",[companyA,p.id,ids.engA,role.project_manager]);
      const [m] = await rows<{id:string}>("insert into project_milestones(company_id,project_id,name) values ($1,$2,'Spans') returning id",[companyA,p.id]);
      await as(ids.engA);
      expect(await rows(`update project_milestones set start_date='2026-12-01',due_date='2026-12-15',status='completed'
        where id=$1 returning progress_pct,completed_at is not null as done,created_by`,[m.id]))
        .toEqual([{progress_pct:100,done:true,created_by:ids.ownerA}]);
      await as(ids.ownerB);
      expect((await db.query("update project_milestones set status='blocked' where id=$1",[m.id])).affectedRows).toBe(0);
    } finally { await db.exec("rollback"); }
  });
  it("adds daily materials, keeps latest estimates and never changes official progress", async () => {
    await as(ids.engA);
    await db.exec("begin");
    try {
      const progress = () => rows("select progress_pct from projects where id=$1",[projA1]);
      const before = await progress();
      await db.query(`insert into site_dprs(company_id,project_id,report_date,weather,skilled_labour_count,
        unskilled_labour_count,concrete_poured_cum,steel_consumed_mt,milestone_summary,safety_incident_count,
        logged_by_user_id,logged_at,site_progress_pct)
        select $1,$2,'2026-10-12','CLEAR',n,2,n,3,'Reinforcement',n,auth.uid(),
        '2026-10-12 08:00Z'::timestamptz+n*interval '1 hour',case when n=2 then null else 45 end from generate_series(1,2) n`,[companyA,projA1]);
      const read = () => rows("select progress,crew::int,concrete::int,steel::int,incidents::int from site_reporting_days($1,$2)",[companyA,projA1]);
      expect(await read()).toEqual([{progress:45,crew:4,concrete:3,steel:6,incidents:3}]);
      expect(await progress()).toEqual(before);
      await as(ids.ownerB);
      expect(await read()).toEqual([]);
    } finally { await db.exec("rollback"); }
  });
});

describe("bank transfer reconciliation",()=>{
  it("matches invoice net after deductions and blocks duplicate transfers and repeat payments",async()=>{
    await as(ids.ownerA);
    await db.exec("begin");
    try {
      const [project]=await rows<{id:string}>("insert into projects(company_id,code,name,contract_value_paise) values ($1,'BANK','Bank test',100000) returning id",[companyA]);
      await admin();
      const bills=await rows<{id:string}>(`insert into payment_requests(company_id,project_id,cost_head_id,vendor_id,bill_number,work_description,taxable_paise,gst_rate_percent,supply_type,cgst_paise,sgst_paise,total_gst_paise,gross_invoice_paise,tds_section,tds_rate_percent,tds_paise,retention_percent,retention_paise,net_payable_paise,submitted_by_user_id)
        select $1,$2,(select id from boq_cost_heads where project_id=$2 order by revised_budget_paise desc limit 1),
          (select id from vendors where company_id=$1 limit 1),'BANK-'||n,'Steel',100,18,'INTRA_STATE',9,9,18,118,'194C_COMPANY',2,2,5,5,111,$3
        from generate_series(1,2) n returning id`,[companyA,project.id,ids.adminA]);
      await as(ids.ownerA);
      const pay="select mark_payment_paid($1,$2,$3)";
      expect(await failsInTransaction(pay,[bills[0].id,"BANK01",111])).toMatch(/not approved/);
      for(const bill of bills) await db.query("select decide_payment_request($1,'APPROVED','Verified')",[bill.id]);
      expect(await failsInTransaction(pay,[bills[0].id,"BANK01",118])).toMatch(/differs from invoice/);
      await db.query(pay,[bills[0].id,"bank01",111]);
      expect(await failsInTransaction(pay,[bills[0].id,"BANK02",111])).toMatch(/not approved/);
      expect(await failsInTransaction(pay,[bills[1].id,"BANK01",111])).toMatch(/company_payment_reference/);
      expect(await rows("select status,transferred_paise from payment_requests where project_id=$1 order by status",[project.id])).toEqual([
        {status:"APPROVED",transferred_paise:null},{status:"PAID",transferred_paise:111},
      ]);
    } finally {await db.exec("rollback");}
  });
});

describe("project monitoring",()=>{
 it("locks versions, records status dates and history and isolates sites",async()=>{
  await as(ids.ownerA);
  await db.exec("begin");
  try{
   const [p]=await rows<{id:string}>("insert into projects(company_id,code,name) values($1,'MON','Monitoring') returning id",[companyA]);
   const scope=[companyA,p.id];
   const [t]=await rows<{id:string}>("insert into project_tasks(company_id,project_id,title,owner_user_id,start_date,end_date,created_by) values($1,$2,'Slab',auth.uid(),'2027-01-04','2027-01-08',auth.uid()) returning id",scope);
   const freeze="select freeze_schedule($1,$2,'Approved') as version";
   expect(await rows(freeze,scope)).toEqual([{version:1}]);
   await db.query("select correct_task_dates($1,'2027-01-04','2027-01-10')",[t.id]);
   expect(await rows(freeze,scope)).toEqual([{version:2}]);
   expect(await rows("select tasks->0->>'end_date' as finish from schedule_baselines where project_id=$1 order by version",[p.id])).toEqual([{finish:"2027-01-08"},{finish:"2027-01-10"}]);
   expect(await failsInTransaction("delete from schedule_baselines")).toMatch(/permission denied/);
   await admin();
   expect(await failsInTransaction("update schedule_baselines set label='changed'")).toMatch(/immutable/);
   await as(ids.ownerA);
   await db.query("select update_project_task($1,$2,$3,'Slab',null,auth.uid(),'completed',100::smallint)",[...scope,t.id]);
   expect(await rows("select actual_start is not null and actual_finish=actual_start as ok from project_tasks where id=$1",[t.id])).toEqual([{ok:true}]);
   expect(await rows("select progress_pct from task_observations where task_id=$1 order by id",[t.id])).toEqual([{progress_pct:0},{progress_pct:100}]);
   await db.query("select record_actuals($1,$2,$3,current_date-5,current_date-1)",[...scope,t.id]);
   expect(await failsInTransaction("select record_actuals($1,$2,$3,current_date-5,current_date+2)",[...scope,t.id])).toMatch(/Actual dates/);
   await as(ids.ownerB);
   expect(await rows("select * from schedule_baselines")).toEqual([]);
   expect(await rows("select * from task_observations where project_id=$1",[p.id])).toEqual([]);
   expect(await failsInTransaction(freeze,scope)).toMatch(/owner/);
  }finally{await db.exec("rollback");}
 });
 it("checks types, lag and holiday changes against approved dates",async()=>{
  await as(ids.ownerA);
  await db.exec("begin");
  try{
   const scope=[companyA,projA1];
   const [a,b]=await rows<{id:string}>(`insert into project_tasks(company_id,project_id,title,owner_user_id,start_date,end_date,created_by)
    values($1,$2,'Alpha',auth.uid(),'2027-01-04','2027-01-08',auth.uid()),($1,$2,'Beta',auth.uid(),'2027-01-05','2027-01-09',auth.uid()) returning id`,scope);
   const sql="insert into task_dependencies(company_id,project_id,depends_on_task_id,task_id,link_type,lag_days) values($1,$2,$3,$4,$5,1)";
   for(const kind of ["SS","FF","SF"])expect(await failsInTransaction(sql,[...scope,a.id,b.id,kind])).toBeNull();
   expect(await failsInTransaction(sql,[...scope,a.id,b.id,"FS"])).toMatch(/dependency/);
   await db.query(sql,[...scope,a.id,b.id,"SS"]);
   expect(await failsInTransaction("select set_work_calendar($1,$2,array[1,2,3,4,5],array['2027-01-05'::date])",scope)).toMatch(/break a dependency/);
  }finally{await db.exec("rollback");}
 });
});

describe("field execution and resource planning",()=>{
 const insert=async(sql:string,args:unknown[])=>(await rows<{id:string}>(sql+" returning id",args))[0].id;
 async function seed(){
  await as(ids.ownerA);
  const p=await insert("insert into projects(company_id,code,name,status,start_date,contract_value_paise) values($1,'FIELD','Field test','active',current_date-9,100000)",[companyA]);
  const args=[companyA,p];
  await db.query("insert into project_members(company_id,project_id,user_id,role_id) values($1,$2,$3,$4)",[...args,ids.engA,role.site_engineer]);
  const t=await insert("insert into project_tasks(company_id,project_id,title,owner_user_id,created_by,start_date,end_date) values($1,$2,'Blockwork',auth.uid(),auth.uid(),current_date-7,current_date+14)",args);
  const l=await insert("insert into site_locations(company_id,project_id,tower,block,floor_name,unit_name) values($1,$2,'Tower A','A','3','301')",args);
  const c=await insert("insert into contractors(company_id,name,trade_category) values($1,'Mason Co','Masonry')",[companyA]);
  await db.query("insert into activity_scopes(company_id,project_id,task_id,location_id,head_id,contractor_id,planned_qty,uom,checklist) values($1,$2,$3,$4,(select id from boq_cost_heads where project_id=$2 limit 1),$5,10,'m2',array['Quality','Dimensions'])",[...args,t,l,c]);
  return [...args,t];
 }
 it("requires another inspector, enforces evidence isolation and derives verified progress",async()=>{
  await db.exec("begin");try{
   const [cid,pid,task]=await seed();
   await admin();
   await db.query("update projects set created_at=now()-interval '10 days' where id=$1",[pid]);
   await as(ids.engA);
   const scope=[cid,pid,task];
   const photo=[cid,pid,ids.engA,"test.jpg"].join("/");
   await db.query("insert into storage.objects(id,bucket_id,name) values(gen_random_uuid(),'site-evidence',$1)",[photo]);
   const submit="insert into site_measurements(company_id,project_id,task_id,quantity,work_date,note,photo_path,latitude,longitude,accuracy_m,located_at) values($1,$2,$3,4,current_date-1,'First run',$4,17.2,78.2,5,now())";
   await db.query(submit,[...scope,photo]);
   const [entry]=await rows<{id:string}>("select id from site_measurements where task_id=$1",[task]);
   const args=[cid,pid,entry.id];
   const approve="select inspect_measurement($1,$2,$3,true,array[1,2],'Verified on site')";
   expect(await failsInTransaction(approve,args)).toMatch(/different engineer/);
   const manual="select update_project_task($1,$2,$3,'Blockwork',null,$4,'completed',100::smallint)";
   expect(await failsInTransaction(manual,[...scope,ids.ownerA])).toMatch(/inspection/);
   const add="insert into site_measurements(company_id,project_id,task_id,quantity,work_date,note) values($1,$2,$3,$4,current_date-1,'Further work')";
   expect(await failsInTransaction(add,[...scope,7])).toMatch(/balance/);
   await as(ids.ownerB);
   expect(await rows("select id from site_measurements")).toEqual([]);
   expect(await rows("select name from storage.objects where name=$1",[photo])).toEqual([]);
   expect(await failsInTransaction(approve,args)).toMatch(/permission/);
   await as(ids.ownerA);
   expect(await failsInTransaction(approve.replace("[1,2]","[1]"),args)).toMatch(/every inspection/);
   expect(await rows("select 1 from missing_site_reports where project_id=$1 and report_date=current_date-1",[pid])).toHaveLength(1);
   await db.query(approve,args);
   expect(await rows("select 1 from missing_site_reports where project_id=$1 and report_date=current_date-1",[pid])).toHaveLength(0);
   expect(await failsInTransaction(approve,args)).toMatch(/already decided/);
   expect(await rows("select progress_pct from project_tasks where id=$1",[task])).toEqual([{progress_pct:40}]);
   await as(ids.engA);
   await db.query(add,[...scope,6]);
   await as(ids.ownerA);
   const [second]=await rows<{id:string}>("select id from site_measurements where task_id=$1 and decision='pending'",[task]);
   await db.query(approve,[cid,pid,second.id]);
   expect(await rows("select status,actual_finish=current_date-1 as ok from project_tasks where id=$1",[task])).toEqual([{status:"completed",ok:true}]);
   expect(await rows("select verified::int from contractor_output($1,$2)",[cid,pid])).toEqual([{verified:10}]);
  }finally{await db.exec("rollback");}
 });
 it("levels hours around holidays, rolls back shortages and matches logged hours to attendance",async()=>{
  await db.exec("begin");try{
   const scope=await seed(),[cid,pid,task]=scope;
   const worker=await insert("insert into workers(company_id,project_id,code,name) values($1,$2,'W1','Sita')",[cid,pid]);
   await db.query("select set_work_calendar($1,$2,array[1,2,3,4,5,6,7],array[current_date-2])",[cid,pid]);
   const schedule="select allocate_hours($1,$2,$3,$4,null,current_date-3,$5,true) as slots";
   expect(await rows(schedule,[...scope,worker,12])).toEqual([{slots:2}]);
   expect(await failsInTransaction(schedule,[...scope,worker,500])).toMatch(/Insufficient/);
   const entries=await rows<{id:string;hours:number;ago:number}>("select id,hours::int,current_date-work_date ago from resource_bookings where project_id=$1 order by work_date",[pid]);
   expect(entries.map(b=>[b.ago,b.hours])).toEqual([[3,8],[1,4]]);
   const log="select log_resource_hours($1,$2,$3,7)";
   const args=[cid,pid,entries[0].id];
   expect(await failsInTransaction(log,args)).toMatch(/attendance/);
   await db.query("insert into labour_attendance(company_id,project_id,worker_id,worker_name,worker_type,attendance_date,present,wage_rate_paise,logged_by) values($1,$2,$3,'Sita','SKILLED',current_date-3,true,80000,auth.uid())",[cid,pid,worker]);
   await db.query(log,args);
   expect(await failsInTransaction(log,args)).toMatch(/already recorded/);
   expect(await failsInTransaction("update labour_attendance set present=false where worker_id=$1",[worker])).toMatch(/hours/);
   expect(await rows("select hours::int from contractor_output($1,$2) where task_id=$3",scope)).toEqual([{hours:7}]);
   const machine=await insert("insert into site_equipment(company_id,project_id,code,name,capacity) values($1,$2,'J1','Excavator',6)",[cid,pid]);
   await db.query("select allocate_hours($1,$2,$3,null,$4,current_date-1,6,false)",[cid,pid,task,machine]);
   expect(await failsInTransaction("select allocate_hours($1,$2,$3,null,$4,current_date-1,1,false)",[...scope,machine])).toMatch(/Insufficient/);
   await as(ids.ownerB);
   expect(await rows("select id from resource_bookings where project_id=$1",[pid])).toEqual([]);
   expect(await failsInTransaction(schedule,[...scope,worker,2])).toMatch(/permission/);
   expect(await rows("select daily_inputs($1,$2,current_date) as v",[cid,pid])).toEqual([{v:null}]);
  }finally{await db.exec("rollback");}
 });
 it("deducts task issues from physical stock and includes them in the auto DPR",async()=>{
  await db.exec("begin");try{
   const scope=await seed(),[cid,pid]=scope;
   const item=await insert("insert into inventory_items(company_id,project_id,sku,name,unit) values($1,$2,'BB','Block','nos')",[cid,pid]);
   await db.query("insert into material_requirements(company_id,project_id,task_id,item_id,quantity,needed_on) values($1,$2,$3,$4,300,current_date)",[...scope,item]);
   await db.query("insert into stock_movements(company_id,project_id,item_id,actor_id,movement_type,quantity) values($1,$2,$3,auth.uid(),'RECEIPT',100)",[cid,pid,item]);
   await db.query("insert into stock_movements(company_id,project_id,task_id,item_id,actor_id,movement_type,quantity) values($1,$2,$3,$4,auth.uid(),'ISSUE',-80)",[...scope,item]);
   expect(await rows("select balance::int from inventory_balances where id=$1",[item])).toEqual([{balance:20}]);
   expect(await rows("select daily_inputs($1,$2,(now() at time zone 'Asia/Kolkata')::date)->'materials'->0->>'qty' as qty",[cid,pid])).toEqual([{qty:"80.000"}]);
  }finally{await db.exec("rollback");}
 });
});

describe("forecast and automation controls", () => {
  const insert = async (sql: string, args: unknown[]) =>
    (await rows<{ id: string }>(sql + " returning id", args))[0].id;
  it("locks a plan once per baseline and keeps it private", async () => {
    await db.exec("begin");
    try {
      await as(ids.ownerA);
      const p = await insert(
        "insert into projects(company_id,code,name,contract_value_paise) values($1,'EV01','Forecast',450000)",
        [companyA],
      );
      const key = [companyA, p];
      await db.query(
        "insert into project_tasks(company_id,project_id,title,owner_user_id,start_date,end_date,created_by) values($1,$2,'Slab',auth.uid(),current_date,current_date+10,auth.uid())",
        key,
      );
      await db.query("select freeze_schedule($1,$2,'Approved')", key);
      const lock = "select lock_forecast($1,$2,1)";
      await db.query(lock, key);
      expect(
        (
          await rows(
            "select sum((h->>'amount')::int)::int as total from forecast_plans f,jsonb_array_elements(f.heads) h where project_id=$1",
            [p],
          )
        )[0].total,
      ).toBe(450000);
      expect(await failsInTransaction(lock, key)).toMatch(/duplicate/i);
      expect(await failsInTransaction("delete from forecast_plans")).toMatch(
        /denied/,
      );
      await as(ids.ownerB);
      expect(await rows("select * from forecast_plans")).toHaveLength(0);
      expect(await failsInTransaction(lock, key)).toMatch(/unavailable/);
      expect(await rows("select forecast_costs($1,$2) as costs", key)).toEqual([
        { costs: [] },
      ]);
    } finally {
      await db.exec("rollback");
    }
  });
  it("links only the right project, line unit and vendor, and prevents double use", async () => {
    await db.exec("begin");
    try {
      await admin();
      const p = await insert(
        "insert into projects(company_id,code,name,contract_value_paise) values($1,'MATCH','Matching',1000000)",
        [companyA],
      );
      const key = [companyA, p];
      const vendor = await insert(
        "insert into vendors(company_id,name,trade_category,gstin,state_code,state_name,contractor_type,default_tds_section) values($1,'Match Steel','Steel','27AABCK1236F1Z1','27','Maharashtra','COMPANY_FIRM','NONE')",
        [companyA],
      );
      const other = await insert(
        "insert into vendors(company_id,name,trade_category,gstin,state_code,state_name,contractor_type,default_tds_section) values($1,'Other Steel','Steel','27AABCK1237F1Z1','27','Maharashtra','COMPANY_FIRM','NONE')",
        [companyA],
      );
      const req = await insert(
        "insert into purchase_requests(company_id,project_id,title,requested_by) values($1,$2,'Steel',$3)",
        [...key, ids.ownerA],
      );
      const po = await insert(
        "insert into purchase_orders(company_id,project_id,request_id,vendor_id,po_number,amount_paise) values($1,$2,$3,$4,'PO-01',100)",
        [...key, req, vendor],
      );
      const line = (unit: string) =>
        insert(
          "insert into purchase_request_items(company_id,request_id,description,quantity,unit,estimated_unit_paise) values($1,$2,'Steel',10,$3,10)",
          [companyA, req, unit],
        );
      const ok = await line("kg"),
        wrong = await line("ton");
      const item = await insert(
        "insert into inventory_items(company_id,project_id,sku,name,unit) values($1,$2,'MS','Steel','kg')",
        key,
      );
      const receipt = await insert(
        "insert into stock_movements(company_id,project_id,item_id,actor_id,movement_type,quantity) values($1,$2,$3,$4,'RECEIPT',10)",
        [...key, item, ids.ownerA],
      );
      const bill = (v: string) =>
        insert(
          `insert into payment_requests(company_id,project_id,cost_head_id,vendor_id,bill_number,work_description,taxable_paise,gst_rate_percent,supply_type,cgst_paise,sgst_paise,total_gst_paise,gross_invoice_paise,tds_section,tds_rate_percent,tds_paise,retention_percent,retention_paise,net_payable_paise,submitted_by_user_id,status)
 values($1,$2,(select id from boq_cost_heads where project_id=$2 limit 1),$3,'Test','Test',100,18,'INTRA_STATE',9,9,18,118,'NONE',0,0,5,5,113,$4,'APPROVED')`,
          [...key, v, ids.ownerA],
        );
      const b = await bill(vendor),
        bad = await bill(other);
      await as(ids.ownerA);
      const link =
        "insert into order_evidence(company_id,project_id,order_id,receipt_id,line_id) values($1,$2,$3,$4,$5)";
      const linkBill =
        "insert into order_evidence(company_id,project_id,order_id,bill_id) values($1,$2,$3,$4)";
      expect(
        await failsInTransaction(link, [...key, po, receipt, wrong]),
      ).toMatch(/unit/);
      expect(await failsInTransaction(linkBill, [...key, po, bad])).toMatch(
        /vendor/,
      );
      await db.query(link, [...key, po, receipt, ok]);
      await db.query(linkBill, [...key, po, b]);
      expect(await failsInTransaction(linkBill, [...key, po, b])).toMatch(
        /duplicate/,
      );
      expect(await failsInTransaction(link, [...key, po, receipt, ok])).toMatch(
        /duplicate/,
      );
      expect(
        await rows("select forecast_costs($1,$2)->0->>'cost' as amount", key),
      ).toEqual([{ amount: "200" }]);
      await as(ids.ownerB);
      expect(await rows("select * from order_evidence")).toHaveLength(0);
      expect(
        await failsInTransaction(link, [...key, po, receipt, ok]),
      ).toBeTruthy();
    } finally {
      await db.exec("rollback");
    }
  });
  it("produces idempotent daily and weekly summaries, escalating overdue work to the owner", async () => {
    await db.exec("begin");
    try {
      await admin();
      const p = await insert(
        "insert into projects(company_id,code,name,status,created_at) values($1,'AUTO','Automation','active',now()-interval '30 days')",
        [companyA],
      );
      await as(ids.ownerA);
      await db.query(
        "insert into project_tasks(company_id,project_id,title,owner_user_id,start_date,end_date,created_by) values($1,$2,'Finishing',auth.uid(),current_date-10,current_date-3,auth.uid())",
        [companyA, p],
      );
      const run =
        "select generate_project_briefs(current_date+(7-extract(isodow from current_date)::int))";
      expect(await failsInTransaction(run)).toMatch(/permission denied/);
      await admin();
      await db.exec(run);
      await db.exec(run);
      await as(ids.ownerA);
      expect(
        await rows(
          "select days,escalated from project_briefs where project_id=$1 order by days",
          [p],
        ),
      ).toEqual([
        { days: 1, escalated: true },
        { days: 7, escalated: true },
      ]);
      expect(
        await rows(
          "select title from notifications where link=$1 order by title",
          ["/projects/" + p + "/forecast"],
        ),
      ).toEqual([
        { title: "AUTO · Escalated schedule risk" },
        { title: "AUTO · Weekly summary" },
      ]);
      await as(ids.ownerB);
      expect(
        await rows("select * from project_briefs where project_id=$1", [p]),
      ).toHaveLength(0);
    } finally {
      await db.exec("rollback");
    }
  });
  it("deduplicates offline reports and denies cross-company uploads", async () => {
    await db.exec("begin");
    try {
      await as(ids.ownerA);
      const sql =
        "insert into site_dprs(company_id,project_id,logged_by_user_id,offline_id,report_date,weather,skilled_labour_count,unskilled_labour_count,concrete_poured_cum,steel_consumed_mt,milestone_summary) values($1,$2,auth.uid(),$3,current_date,'CLEAR',4,2,5,1,'Offline update')";
      const args = [companyA, projA1, ids.newbie];
      await db.query(sql, args);
      expect(await failsInTransaction(sql, args)).toMatch(/duplicate/);
      await as(ids.ownerB);
      expect(await failsInTransaction(sql, args)).toMatch(/row-level/);
    } finally {
      await db.exec("rollback");
    }
  });
});

describe("execution programme and site control", () => {
  const publish = "select publish_execution($1,$2,$3,$4,'2026-12-01 17:00')";
  const log = "select record_execution($1,$2,1,$3)";
  const uid = () => crypto.randomUUID();
  async function fixture() {
    await as(ids.ownerA);
    const [{ id: p, day, monday }] = await rows<{
      id: string;
      day: string;
      monday: string;
    }>(
      "insert into projects(company_id,code,name,status) values($1,'CTRL','Workshop','active') returning id,(now() at time zone 'Asia/Kolkata')::date::text as day,date_trunc('week',now() at time zone 'Asia/Kolkata')::date::text as monday",
      [companyA],
    );
    const { blank, newJob } = await import("@/lib/control/schedule");
    const node = newJob(day + "T08:00", "Pour");
    const plan = { ...blank(), nodes: [node] };
    const key = [companyA, p];
    await db.query(publish, [...key, 0, JSON.stringify(plan)]);
    const entry = (kind: string, fields = {}) => [
      ...key,
      JSON.stringify({ id: uid(), kind, activity: node.id, ...fields }),
    ];
    return { p, day, monday, plan, node, key, entry };
  }
  it("serializes revisions and rejects cross-tenant, stale and invalid event writes", async () => {
    await db.exec("begin");
    try {
      const { key, plan, entry, node } = await fixture();
      expect(
        await failsInTransaction(publish, [...key, 0, JSON.stringify(plan)]),
      ).toMatch(/Newer programme/);
      expect(
        await failsInTransaction(log, entry("output", { qty: 3 })),
      ).toMatch(/transition/);
      const start = entry("start");
      await db.query(log, start);
      await db.query(log, start);
      expect(await rows("select * from execution_events")).toHaveLength(1);
      expect(await failsInTransaction(log, entry("start"))).toMatch(
        /transition/,
      );
      await db.query(log, entry("pause", { note: "Rain" }));
      expect(
        await failsInTransaction(log, entry("output", { qty: 4 })),
      ).toMatch(/transition/);
      await db.query(log, entry("resume"));
      await db.query(log, entry("output", { qty: 3.5 }));
      await db.query(log, entry("complete"));
      expect(await failsInTransaction(log, entry("resume"))).toMatch(
        /transition/,
      );
      expect(await failsInTransaction("delete from execution_events")).toMatch(
        /permission/,
      );
      expect(
        await failsInTransaction(publish, [
          ...key,
          1,
          JSON.stringify({ ...plan, nodes: [{ ...node, unit: "new" }] }),
        ]),
      ).toMatch(/preserved/);
      await db.query(publish, [...key, 1, JSON.stringify(plan)]);
      expect(
        await failsInTransaction(log, entry("meeting", { note: "Plan" })),
      ).toMatch(/latest/);
      await as(ids.ownerB);
      expect(await failsInTransaction(log, entry("start"))).toMatch(/denied/);
      expect(await rows("select * from execution_events")).toEqual([]);
      expect(
        await rows("select execution_portfolio($1) as items", [companyA]),
      ).toEqual([{ items: [] }]);
    } finally {
      await db.exec("rollback");
    }
  });

  it("pairs personnel and machine clocks and validates ownership and action closure", async () => {
    await db.exec("begin");
    try {
      const { key, entry } = await fixture();
      const [w] = await rows(
        "insert into workers(company_id,project_id,code,name) values($1,$2,'T1','Raj') returning id",
        key,
      );
      const [m] = await rows(
        "insert into site_equipment(company_id,project_id,code,name,capacity) values($1,$2,'C1','Crane',4) returning id",
        key,
      );
      expect(
        await failsInTransaction(log, entry("in", { resource: m.id })),
      ).toMatch(/worker/);
      await db.query(log, entry("in", { resource: w.id }));
      expect(
        await failsInTransaction(log, entry("in", { resource: w.id })),
      ).toMatch(/transition/);
      await db.query(log, entry("out", { resource: w.id }));
      for (const kind of ["on", "idle", "run", "off"])
        await db.query(log, entry(kind, { resource: m.id }));
      expect(
        await failsInTransaction(log, entry("off", { resource: m.id })),
      ).toMatch(/transition/);
      for (const kind of ["meeting", "handover", "ready", "delay"])
        await db.query(log, entry(kind, { note: "Evening shift" }));
      for (const kind of ["constraint", "action", "recovery"]) {
        expect(
          await failsInTransaction(log, entry(kind, { note: "Check crane" })),
        ).toMatch(/owner/);
        const related = uid();
        await db.query(
          log,
          entry(kind, {
            id: related,
            note: "Check crane",
            responsible: "Lead",
            due: "2027-01-01",
          }),
        );
        await db.query(log, entry("resolve", { related, note: "Cleared" }));
        expect(
          await failsInTransaction(
            log,
            entry("resolve", { related, note: "Again" }),
          ),
        ).toMatch(/duplicate/);
      }
    } finally {
      await db.exec("rollback");
    }
  });
  it("enforces frozen windows, carry balances, alerts, snapshots and scoped PPC", async () => {
    await db.exec("begin");
    try {
      const { p, entry, monday } = await fixture();
      const target = { qty: 12, windows: [[0, 1]] };
      expect(
        await failsInTransaction(
          log,
          entry("plan", {
            qty: 10,
            windows: [
              [0, 60],
              [30, 100],
            ],
          }),
        ),
      ).toMatch(/windows/);
      const related = uid();
      await db.query(log, entry("plan", { ...target, id: related }));
      await admin();
      await db.query("update execution_events set day=day-1 where id=$1", [
        related,
      ]);
      await db.query(
        "update execution_plans set published_at=published_at-interval '1 day' where project_id=$1",
        [p],
      );
      await as(ids.ownerA);
      expect(
        await failsInTransaction(
          log,
          entry("plan", { ...target, related, qty: 15 }),
        ),
      ).toMatch(/carry/);
      await db.query(log, entry("plan", { ...target, related }));
      await db.query(log, entry("freeze", { day: monday, activity: null }));
      expect(await failsInTransaction(log, entry("plan", target))).toMatch(
        /frozen/,
      );
      expect(await failsInTransaction("select execution_watch()")).toMatch(
        /permission/,
      );
      expect(
        await rows(
          "select locked,qty::int from execution_targets where day=(now() at time zone 'Asia/Kolkata')::date",
        ),
      ).toEqual([{ locked: true, qty: 12 }]);
      await admin();
      await db.exec(
        "select execution_watch();select execution_watch();select close_execution_day();select close_execution_day()",
      );
      if (
        (
          await rows<{ after: boolean }>(
            "select (now() at time zone 'Asia/Kolkata')::time >= '00:01'::time as after",
          )
        )[0].after
      ) {
        expect(
          await rows("select * from execution_alerts where project_id=$1", [p]),
        ).toHaveLength(1);
        expect(
          await rows(
            "select title from notifications where link=$1 and user_id=$2",
            ["/projects/" + p + "/control?tab=live", ids.ownerA],
          ),
        ).toHaveLength(1);
      }
      await as(ids.ownerA);
      expect(
        await rows(
          "select total from execution_snapshots where project_id=$1",
          [p],
        ),
      ).toEqual([{ total: 1 }]);
      await db.query(log, entry("start"));
      await db.query(log, entry("output", { qty: 12 }));
      expect(
        await rows("select execution_portfolio($1)->0->>'achieved' as met", [
          companyA,
        ]),
      ).toEqual([{ met: "1" }]);
    } finally {
      await db.exec("rollback");
    }
  });
});
