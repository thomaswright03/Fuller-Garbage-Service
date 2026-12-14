import Link from "next/link";

/** Financial status header: title, the Overview / Revenue / Costs tabs, and month arrows. */
export default function FinanceHeader({ tab, title, sub, month, label, prev, next }: { tab: "overview" | "revenue" | "costs"; title: string; sub: string; month: string; label: string; prev: string; next: string }) {
  const tabs = [["overview", "Overview", "/owner/money"], ["revenue", "Revenue", "/owner/money/revenue"], ["costs", "Costs", "/owner/money/costs"]] as const;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="h1">{title}</h1><p className="muted">{sub}</p></div>
        <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] p-1">
          <a href={`?m=${prev}`} className="px-2.5 py-1 rounded-lg hover:bg-[var(--surface-2)]" aria-label="Previous month">‹</a>
          <span className="px-2 text-sm font-semibold">{label}</span>
          <a href={`?m=${next}`} className="px-2.5 py-1 rounded-lg hover:bg-[var(--surface-2)]" aria-label="Next month">›</a>
        </div>
      </div>
      <nav className="flex gap-1 rounded-xl bg-[var(--surface-2)] p-1 w-fit" aria-label="Financial status pages">
        {tabs.map(([k, l, href]) => (
          <Link key={k} href={`${href}?m=${month}`} aria-current={tab === k ? "page" : undefined}
            className={`rounded-lg px-4 py-1.5 text-sm font-semibold ${tab === k ? "bg-[var(--surface)] shadow-sm text-[var(--text)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}>{l}</Link>
        ))}
      </nav>
    </div>
  );
}
