import { expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { allOptions, pageNumber, registerPage } from "@/lib/pagination";
import { RegisterPager } from "@/components/RegisterPager";

const records = Array.from({length:1028},(_,i) => i);
const fetchRange = async (start:number,end:number) => ({
  data:records.slice(start,Math.min(start+8,end+1)), count:records.length,
  error:null, status:start>=records.length ? 416 : 206,
});

it("reaches pages beyond API caps and loads selectors independently",async () => {
  const p = await registerPage("41",fetchRange);
  const last = await registerPage("42",fetchRange);
  expect(p.rows).toEqual(records.slice(1000,1025));
  expect(last).toEqual({page:42,rows:[1025,1026,1027],total:1028});
  expect(await allOptions(fetchRange)).toEqual(records);
});

it("handles old page links, invalid input and service errors",async () => {
  for (const raw of ["-1","0","1.5","2x","1e4","9007199254740991",["2","3"],undefined]) {
    expect(pageNumber(raw)).toBe(1);
  }
  expect((await registerPage("100",fetchRange)).page).toBe(1);
  await expect(registerPage("1",async () => ({status:500,error:{code:"XX"},count:null,data:null}))).rejects.toThrow();
  await expect(registerPage("1",async () => ({status:200,error:null,count:1,data:[]}))).rejects.toThrow();
});

it("keeps the second budget list on its page while navigating",() => {
  const html = renderToStaticMarkup(createElement(RegisterPager,{
    label:"Cost heads",path:"/budgets",field:"heads",page:2,total:65,other:{revisions:4},
  }));
  expect(html).toContain("26–50 of 65");
  expect(html).toContain("/budgets?revisions=4&amp;heads=3#heads");
  expect(html).toContain("/budgets?revisions=4#heads");
});
