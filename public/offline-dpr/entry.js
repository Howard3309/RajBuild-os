"use strict";
const el = (id) => document.getElementById(id);
const report = el("form");
let db,
  profile,
  session,
  busy = false;
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const same = (a, b) => a && b && a.user === b.user && a.company === b.company;
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("rajbuild-mobile-reports", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("access");
      request.result.createObjectStore("drafts", { keyPath: "offlineId" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function operation(store, method, ...args) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      store,
      method.startsWith("get") ? "readonly" : "readwrite",
    );
    const request = tx.objectStore(store)[method](...args);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}
function failure() {
  el("notice").textContent =
    "Could not access local storage. Keep the form open and check browser storage settings.";
}
function network() {
  el("network").textContent = navigator.onLine
    ? "Connected · Sync requires sign-in"
    : "Offline · Saved on this device";
}
function reset() {
  const project = report.elements.projectId.value;
  report.reset();
  report.elements.projectId.value = project;
  report.elements.reportDate.max = today();
  report.elements.reportDate.value = today();
}
async function renderQueue() {
  const entries = await operation("drafts", "getAll");
  el("count").textContent = entries.length + " waiting to sync";
  el("list").replaceChildren();
  for (const row of entries) {
    if (!same(profile, row)) continue;
    const item = document.createElement("li");
    const project = profile.projects.find((p) => p.id === row.projectId);
    item.textContent =
      (project?.code ?? "Unavailable project") +
      " · " +
      row.reportDate +
      " · " +
      row.summary;
    const remove = document.createElement("button");
    remove.className = "secondary";
    remove.textContent = "Discard unsent report";
    remove.onclick = async () => {
      if (!busy && confirm("Permanently discard this local report?")) {
        await operation("drafts", "delete", row.offlineId);
        await renderQueue();
      }
    };
    item.append(remove);
    el("list").append(item);
  }
  el("forget").disabled = entries.length > 0;
}
async function sync() {
  if (busy || !profile) return;
  busy = true;
  el("sync").disabled = true;
  try {
    const entries = await operation("drafts", "getAll");
    let sent = 0,
      warning = "";
    for (const row of entries) {
      if (!navigator.onLine) {
        warning = "Saved offline. Reconnect to sync.";
        break;
      }
      if (!same(profile, row)) {
        warning = "Use the original account to upload pending reports.";
        break;
      }
      try {
        const response = await fetch("/dprs/sync", {
          method: "POST",
          redirect: "error",
          headers: {
            "Content-Type": "application/json",
            "X-RajBuild": "offline-dpr",
          },
          body: JSON.stringify(row),
        });
        if (!response.ok || (await response.json()).saved !== row.offlineId) {
          warning =
            response.status >= 500
              ? "Service unavailable. The entry remains queued."
              : response.status === 422
                ? "Check report values and date. The entry remains queued."
                : "Check sign-in and project permissions. The entry remains queued.";
          continue;
        }
      } catch {
        warning =
          "Sync interrupted. Check connection and sign-in. Retry when ready.";
        break;
      }
      await operation("drafts", "delete", row.offlineId);
      sent++;
    }
    el("state").textContent = (sent ? sent + " uploaded. " : "") + warning;
    await renderQueue();
  } catch {
    failure();
  } finally {
    busy = false;
    el("sync").disabled = false;
  }
}
async function start() {
  el("setup").hidden = true;
  el("pending").hidden = false;
  if (profile.projects.length) {
    report.hidden = false;
    report.elements.projectId.replaceChildren(
      ...profile.projects.map((p) => new Option(p.code, p.id)),
    );
    reset();
  }
  await renderQueue();
  await sync();
}
async function init() {
  network();
  if (
    !("serviceWorker" in navigator) ||
    !window.indexedDB ||
    !crypto.randomUUID
  ) {
    el("notice").textContent =
      "Offline reporting needs a secure browser with local storage.";
    return;
  }
  db = await openDB();
  profile = await operation("access", "get", "profile");
  try {
    const result = await fetch("/dprs/sync", {
      cache: "no-store",
      redirect: "manual",
    });
    if (result.ok) session = await result.json();
    if (!session) {
      el("notice").textContent =
        "Sign in and reopen this page to access reports.";
      return;
    }
  } catch {
    if (!profile) {
      el("notice").textContent =
        "Connect and sign in once to enable this device.";
      return;
    }
  }
  if (profile && session && !same(profile, session)) {
    el("notice").textContent =
      "Another account or company enabled this browser. Return to that workspace and sync pending reports before clearing access.";
    if (!(await operation("drafts", "getAll")).length) {
      await operation("access", "delete", "profile");
      profile = null;
      el("notice").textContent = "";
    } else return;
  }
  if (profile) {
    if (session) {
      profile = session;
      await operation("access", "put", profile, "profile");
    }
    await start();
  } else if (session?.projects.length) el("setup").hidden = false;
  else el("notice").textContent = "No assigned projects with report access.";
}
el("enable").onclick = async () => {
  el("enable").disabled = true;
  try {
    await navigator.serviceWorker.register("./worker.js", { scope: "./" });
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(reject, 15000)),
    ]);
    await operation("access", "put", session, "profile");
    profile = session;
    await start();
  } catch {
    el("notice").textContent =
      "Could not prepare offline access. Reconnect and allow browser storage.";
  } finally {
    el("enable").disabled = false;
  }
};
report.onsubmit = async (event) => {
  event.preventDefault();
  if (busy) {
    el("notice").textContent =
      "Wait for the current upload to finish before saving.";
    return;
  }
  if (!same(profile, await operation("access", "get", "profile"))) {
    el("notice").textContent =
      "Device access changed. Reopen this form with your original account.";
    return;
  }
  const values = Object.fromEntries(new FormData(report));
  values.summary = values.summary.trim();
  if (values.summary.length < 8) {
    el("notice").textContent = "Enter at least 8 characters in the summary.";
    return;
  }
  el("save").disabled = true;
  try {
    const data = {
      ...values,
      user: profile.user,
      company: profile.company,
      offlineId: crypto.randomUUID(),
    };
    await operation("drafts", "add", data);
    reset();
    el("notice").textContent = "";
    await renderQueue();
    await sync();
    window.scrollTo(0, 0);
  } catch {
    failure();
  } finally {
    el("save").disabled = false;
  }
};
el("sync").onclick = sync;
el("forget").onclick = async () => {
  if (!busy && !(await operation("drafts", "getAll")).length) {
    await operation("access", "delete", "profile");
    location.reload();
  }
};
window.addEventListener("online", () => {
  network();
  sync();
});
window.addEventListener("offline", network);
init().catch(failure);
