"use client";
import { useActionState, useState, type ReactNode } from "react";
import { saveSite } from "./actions";

export function Form({
  project,
  op,
  label,
  children,
}: {
  project: string;
  op: string;
  label: string;
  children: ReactNode;
}) {
  const [state, submit, pending] = useActionState(saveSite, undefined);
  return (
    <form action={submit} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="project" value={project} />
      <input type="hidden" name="op" value={op} />
      {children}
      <button
        disabled={pending}
        className="rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
      >
        {pending ? "Saving…" : label}
      </button>
      {state && (
        <span role="status" className={state.error ? "text-crit" : "text-ok"}>
          {state.error || state.success}
        </span>
      )}
    </form>
  );
}
export function Photo() {
  const [gps, setGps] = useState("");
  const [status, setStatus] = useState(
    "Optional. A photo requires your current location.",
  );
  function locate() {
    setGps("");
    if (!navigator.geolocation) {
      setStatus("Location unavailable on this device.");
      return;
    }
    setStatus("Locating…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const { latitude, longitude, accuracy } = p.coords;
        setGps(
          JSON.stringify({
            latitude,
            longitude,
            accuracy_m: accuracy,
            located_at: new Date(p.timestamp).toISOString(),
          }),
        );
        setStatus("Device location recorded · ±" + Math.round(accuracy) + " m");
      },
      () => setStatus("Allow location access or submit without a photo."),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }
  return (
    <div className="w-full rounded-lg bg-surface p-3">
      <label>
        Site photo · up to 3.5 MB
        <input
          name="photo"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          onChange={() => {
            setGps("");
            setStatus("Record location for this photo.");
          }}
        />
      </label>
      <input type="hidden" name="gps" value={gps} />
      <button
        type="button"
        onClick={locate}
        className="mr-3 font-semibold text-navy-700 underline"
      >
        Record current location
      </button>
      <span role="status">{status}</span>
      <p className="text-xs text-ink-soft">
        Photo and GPS reading will be shared with authorised site and inspection
        users.
      </p>
    </div>
  );
}
