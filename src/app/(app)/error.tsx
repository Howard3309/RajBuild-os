"use client";

export default function WorkspaceError({ reset }: { reset: () => void }) {
  return (
    <section role="alert" className="max-w-lg rounded-lg border border-line bg-white p-6">
      <h1 className="text-lg font-semibold">This page could not be loaded</h1>
      <p className="mt-2 text-sm text-ink-soft">Try again to reload your workspace data.</p>
      <button onClick={reset} className="mt-4 rounded-md bg-navy-900 px-4 py-2 text-sm font-semibold text-white">Try again</button>
    </section>
  );
}
