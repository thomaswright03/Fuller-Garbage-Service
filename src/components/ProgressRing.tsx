/** A ring that fills as work gets done: "4 of 6" in the middle, a label underneath. */
export default function ProgressRing({ done, total, label, size = 132 }: { done: number; total: number; label: string; size?: number }) {
  const r = 52, c = 2 * Math.PI * r;
  const share = total > 0 ? Math.min(1, done / total) : 0;
  const all = total > 0 && done >= total;
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="relative" style={{ width: size, height: size }}>
        <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden>
          <circle cx="60" cy="60" r={r} fill="none" stroke="var(--border)" strokeWidth="11" />
          {share > 0 && <circle cx="60" cy="60" r={r} fill="none" stroke={all ? "#10b981" : "var(--accent)"} strokeWidth="11" strokeLinecap="round" strokeDasharray={`${c * share} ${c}`} />}
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">
          <div className="text-2xl font-extrabold leading-none num">{done}<span className="text-base font-semibold text-[var(--muted)]"> of {total}</span></div>
        </div>
      </div>
      <div className="text-sm font-semibold text-[var(--text-2)]">{label}</div>
    </div>
  );
}
