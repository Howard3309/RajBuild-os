export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="6" fill="#172a4d" />
      <rect x="7" y="7" width="8" height="18" fill="#d4a24c" />
      <rect x="17" y="7" width="8" height="8" fill="#9fb2d3" />
      <rect x="17" y="17" width="8" height="8" fill="#ffffff" />
    </svg>
  );
}

export function BrandLockup({ tone = "dark" }: { tone?: "dark" | "light" }) {
  const main = tone === "dark" ? "text-white" : "text-ink";
  const sub = tone === "dark" ? "text-navy-300" : "text-ink-faint";
  return (
    <div className="flex items-center gap-3">
      <BrandMark />
      <div className="leading-tight">
        <div className={`text-[15px] font-bold tracking-wide ${main}`}>RAJBUILD OS</div>
        <div className={`text-[11px] font-medium ${sub}`}>by Raj Enterprises</div>
      </div>
    </div>
  );
}
