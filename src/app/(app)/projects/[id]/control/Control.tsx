"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { supabaseConfig, isLiveMode } from "@/lib/env";
import {
  type BoardData,
  type EventKind,
  commitments,
  liveRuns,
} from "@/lib/control/metrics";
import {
  type Plan,
  type Period,
  range,
  periods,
  solve,
  stamp,
  wall,
  date,
  DAY,
  minute,
} from "@/lib/control/schedule";
import { submitControl } from "./actions";
import { Planner } from "./Planner";
import { Live } from "./Live";
import { Daily, Weekly, Register } from "./Planning";
import { projectBounds } from "@/lib/control/visuals";
import { Monitoring } from "./Monitoring";
import { type Core, type Input } from "./shared";
import "./control.css";

const tabs = {
  programme: "Programme",
  live: "Live site",
  day: "Daily plan",
  week: "Weekly review",
  register: "Actions & handover",
  visuals: "Progress",
};
type Tab = keyof typeof tabs;
export function Control({
  data,
  initial,
  tab,
  inventory,
}: {
  data: BoardData;
  initial: number;
  tab?: string;
  inventory: boolean;
}) {
  const router = useRouter();
  const [current, select] = useState<Tab>(
    tab && Object.hasOwn(tabs, tab)
      ? (tab as Tab)
      : data.revision
        ? "live"
        : "programme",
  );
  const [now, tick] = useState(initial),
    [when, focusOn] = useState(""),
    [period, setPeriod] = useState<Period>("Week");
  const [status, signal] = useState("Connecting"),
    [busy, setBusy] = useState(false);
  const [feedback, show] = useState({ error: false, message: "" });
  const [draft, setDraft] = useState<{ plan: Plan; revision: number } | null>(
    null,
  );
  const submitting = useRef(false);
  const focus = when || stamp(now),
    today = date(now),
    day = focus.slice(0, 10);
  const rows = useMemo(() => solve(data.plan), [data.plan]);
  const runs = useMemo(
    () => liveRuns(data.plan, data.events, data.tasks),
    [data],
  );
  const forecast = useMemo(
    () => solve(data.plan, runs, now),
    [data, runs, now],
  );
  const goals = useMemo(() => commitments(data.events, now), [data, now]);
  const span = range(
    period,
    focus,
    ...projectBounds(data, rows, forecast, now),
  );
  useEffect(() => {
    const offset = initial - wall(new Date().toISOString());
    const clock = setInterval(
      () => tick(wall(new Date().toISOString()) + offset),
      15000,
    );
    if (!isLiveMode) return () => clearInterval(clock);
    const db = createBrowserClient(supabaseConfig.url, supabaseConfig.anonKey);
    let refresh: ReturnType<typeof setTimeout>;
    const reload = () => {
      clearTimeout(refresh);
      refresh = setTimeout(() => {
        if (!document.hidden) router.refresh();
      }, 500);
    };
    const channel = db.channel("execution-" + data.id);
    for (const table of [
      "execution_events",
      "execution_plans",
      "execution_snapshots",
      "execution_alerts",
    ])
      channel.on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table,
          filter: "project_id=eq." + data.id,
        },
        reload,
      );
    channel.subscribe((s) =>
      signal(s === "SUBSCRIBED" ? "Live" : "Refresh every 45s"),
    );
    const fallback = setInterval(reload, 45000);
    document.addEventListener("visibilitychange", reload);
    return () => {
      clearInterval(clock);
      clearInterval(fallback);
      clearTimeout(refresh);
      document.removeEventListener("visibilitychange", reload);
      void db.removeChannel(channel);
    };
  }, [data.id, router, initial]);
  async function submit(op: "publish" | "log", payload: unknown) {
    if (submitting.current) return false;
    submitting.current = true;
    setBusy(true);
    try {
      const message = await submitControl(
        data.id,
        op === "publish" && draft ? draft.revision : data.revision,
        op,
        payload,
      );
      show({
        error: !!message,
        message: message || (op === "log" ? "Recorded" : "Programme published"),
      });
      if (!message) {
        if (op === "publish") setDraft(null);
        router.refresh();
      }
      return !message;
    } catch {
      show({
        error: true,
        message:
          "Save could not be confirmed. Refresh and check the event log before retrying.",
      });
      return false;
    } finally {
      setBusy(false);
      submitting.current = false;
    }
  }
  const log = (kind: EventKind, values: Input = {}) =>
    submit("log", { ...values, kind, id: crypto.randomUUID() });
  const core: Core = {
    data,
    now,
    today,
    day,
    focus,
    period,
    span,
    rows,
    forecast,
    runs,
    goals,
    log,
    busy,
    canLog: !!data.revision && !data.closed && (data.site || data.manager),
    setFocus: focusOn,
    setPeriod,
  };
  return (
    <div className="rb-control">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link className="back" href={"/projects/" + data.id}>
          ← {data.name}
        </Link>
        <Link className="back" href={"/projects/" + data.id + "/forecast"}>
          Forecast & alerts
        </Link>
      </div>
      <header className="mb-4 rounded-xl bg-navy-950 p-5 text-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold">Project control centre</h1>
          <span className="text-xs text-navy-300">
            {status} · {stamp(now).replace("T", " ")} IST · Revision{" "}
            {data.revision}
          </span>
        </div>
        <nav
          className="mt-4 flex flex-wrap gap-1"
          aria-label="Project controls"
        >
          {(Object.keys(tabs) as Tab[]).map((k) => (
            <button
              aria-pressed={k === current}
              key={k}
              className={k === current ? "active" : ""}
              onClick={() => {
                select(k);
                show({ message: "", error: false });
                if (k === "live") {
                  focusOn("");
                  setPeriod("Day");
                }
                if (k === "week") setPeriod("Week");
                if (k === "day") setPeriod("Day");
              }}
            >
              {tabs[k]}
            </button>
          ))}
        </nav>
      </header>
      <TimeSelector c={core} />
      {feedback.message && (
        <div
          role="status"
          className={
            "sticky top-2 z-30 mb-4 rounded-md border bg-white p-3 font-semibold shadow " +
            (feedback.error ? "text-crit" : "text-ok")
          }
        >
          {feedback.message}
          <button
            className="minor ml-4"
            onClick={() => show({ message: "", error: false })}
          >
            Dismiss
          </button>
        </div>
      )}
      {data.closed && <p className="note">Closed project · Read only</p>}
      {!data.revision && (
        <p className="note">
          A project manager can start in Programme by loading existing project
          tasks or creating activities. Publish the first revision to enable
          live logging.
        </p>
      )}
      {draft && (
        <p className="note">
          {draft.revision !== data.revision
            ? "A newer revision is available. Discard your draft and reapply edits."
            : "Unpublished execution changes. Other tabs continue to use the published revision."}
        </p>
      )}
      {current === "programme" && (
        <Planner
          key={draft?.revision ?? data.revision}
          core={core}
          plan={draft?.plan ?? data.plan}
          change={(plan) =>
            setDraft({ plan, revision: draft?.revision ?? data.revision })
          }
          dirty={!!draft}
          discard={() => setDraft(null)}
          publish={() => submit("publish", draft?.plan)}
        />
      )}
      {current === "live" && <Live c={core} />}
      {current === "day" && <Daily c={core} inventory={inventory} />}
      {current === "week" && <Weekly c={core} />}
      {current === "register" && <Register c={core} />}
      {current === "visuals" && <Monitoring c={core} />}
    </div>
  );
}

export function TimeSelector({ c }: { c: Core }) {
  const { period, focus, span, setPeriod, setFocus: focusOn } = c;
  function jump(direction: number) {
    if (period === "Month" || period === "Quarter") {
      const t = new Date(span[0] * 60000);
      t.setUTCMonth(t.getUTCMonth() + direction * (period === "Month" ? 1 : 3));
      focusOn(stamp(t.valueOf() / 60000));
    } else
      focusOn(
        stamp(
          minute(focus) +
            direction *
              (period === "Week" ? 7 * DAY : period === "Hour" ? 60 : DAY),
        ),
      );
  }

  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <div className="flex flex-wrap gap-1">
        {periods.map((p) => (
          <button
            key={p}
            aria-pressed={period === p}
            className={period === p ? "" : "minor"}
            onClick={() => setPeriod(p)}
          >
            {p}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-1">
        <button
          aria-label="Previous period"
          className="minor"
          disabled={period === "Project"}
          onClick={() => jump(-1)}
        >
          ‹
        </button>
        <label>
          Focus · IST
          <input
            type="datetime-local"
            value={focus}
            onChange={(e) => {
              if (e.target.value && e.target.value.length === 16)
                focusOn(e.target.value);
            }}
          />
        </label>
        <button
          aria-label="Next period"
          className="minor"
          disabled={period === "Project"}
          onClick={() => jump(1)}
        >
          ›
        </button>
        <button className="minor" onClick={() => focusOn("")}>
          Now
        </button>
      </div>
    </div>
  );
}
