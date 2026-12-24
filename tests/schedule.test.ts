import { expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Gantt } from "@/components/Gantt";
import { SiteChart } from "@/components/SiteChart";
import { dayOf, isOverdue, timeline, type TimelineRow } from "@/lib/schedule";

const row:TimelineRow = {id:"m",name:"Structure",status:"in_progress",start:"2028-02-28",end:"2028-03-01",progress:34};
it("plots inclusive days and deadline markers without inventing missing dates",() => {
  const axis = timeline([row],"2028-02-29",1)!;
  expect(dayOf(row.end!)-dayOf(row.start!)).toBe(2);
  expect(axis.today).toBe(50);
  expect(axis.position(row)!.width).toBeCloseTo(3*axis.position({...row,start:row.end})!.width);
  expect(axis.position({...row,start:null})!.width).toBe(0);
  expect(axis.position({...row,start:null,end:null})).toBeNull();
  expect(axis.position({...row,start:"2028-03-02"})).toBeNull();
  expect(timeline([],"2028-02-29",1)).toBeNull();
});
it("flags only unfinished items past their due date",() => {
  expect(isOverdue(row,row.end!)).toBe(false);
  expect(isOverdue(row,"2028-03-02")).toBe(true);
  expect(isOverdue({...row,status:"completed"},"2028-03-02")).toBe(false);
  const html = renderToStaticMarkup(createElement(Gantt,{rows:[row],today:"2028-03-03",title:"Work schedule"}));
  expect(html).toContain("34%");
  expect(html).toContain("Overdue");
  expect(html).not.toContain("NaN");
});
it("keeps missing site estimates distinct from zero",() => {
  const html = renderToStaticMarkup(createElement(SiteChart,{days:[
    {day:"2026-12-18",progress:0,crew:20,steel:2,concrete:10,incidents:0},
    {day:"2026-12-19",progress:null,crew:21,steel:0.5,concrete:5,incidents:1},
  ]}));
  expect(html).toContain("0%");
  expect(html).toContain("—");
  expect(html).toContain("2.5");
});
