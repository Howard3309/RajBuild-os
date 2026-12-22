"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";

export async function switchCompany(form: FormData) {
  const session = await requireSession();
  const company = session.companies.find(({ id }) => id === form.get("companyId"));
  if (session.mode === "live" && company) {
    (await cookies()).set("rb_company", company.id, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/",
    });
  }
  redirect("/dashboard");
}
