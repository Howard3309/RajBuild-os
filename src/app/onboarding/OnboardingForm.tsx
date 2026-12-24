"use client";

import { useActionState } from "react";
import { createFirstCompany, type OnboardingState } from "./actions";

const input="w-full rounded-md border border-line bg-white px-3 py-2 text-sm";
const label="mb-1 block text-sm font-medium text-ink";

export function OnboardingForm() {
  const [state,action,pending]=useActionState<OnboardingState,FormData>(createFirstCompany,undefined);
  return (
    <form action={action} className="grid gap-4 p-5 sm:grid-cols-2">
      <div className="sm:col-span-2"><label className={label} htmlFor="company-name">Company name</label><input id="company-name" name="name" required minLength={2} maxLength={120} className={input}/></div>
      <div className="sm:col-span-2"><label className={label} htmlFor="legal-name">Legal name</label><input id="legal-name" name="legalName" className={input}/></div>
      <div><label className={label} htmlFor="gstin">GSTIN</label><input id="gstin" name="gstin" className={`${input} uppercase`}/></div>
      <div><label className={label} htmlFor="state-code">GST state code</label><input id="state-code" name="stateCode" required pattern="[0-9]{2}" placeholder="27" className={input}/></div>
      <div><label className={label} htmlFor="state-name">State</label><input id="state-name" name="stateName" className={input}/></div>
      <div><label className={label} htmlFor="city">City</label><input id="city" name="city" className={input}/></div>
      <div className="sm:col-span-2"><button disabled={pending} className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">{pending?"Creating":"Create company"}</button></div>
      {state?.error&&<div className="sm:col-span-2"><p role="alert" className="rounded-md bg-crit-bg px-3 py-2 text-sm text-crit">{state.error}</p></div>}
    </form>
  );
}
