import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { bottlenecks, pipeInputs } from "@/lib/bottleneck";
import BottleneckPipe from "@/components/BottleneckPipe";
import Icon from "@/components/Icon";

export const metadata = { title: "Bottleneck" };
export const dynamic = "force-dynamic";

/** Operations · Bottleneck: what's limiting the business right now, worst first, each with where to fix it. */
export default async function Bottleneck() {
  await requireOwner();
  const [issues, pipe] = await Promise.all([bottlenecks(), pipeInputs()]);
  const top = issues[0];
  const reds = issues.filter((i) => i.level === "red").length;
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div><h1 className="h1">Bottleneck</h1><p className="muted">Customers flow down the pipe, from the first knock to cash on the 10th. Each stretch is as wide as the share it lets through, and the narrowest one is what&apos;s holding you back. Move a slider to see what changes.</p></div>

      <BottleneckPipe live={pipe.live} fixed={pipe.fixed} noData={pipe.noData} />

      <div className="pt-2"><h2 className="h2">Fix-it list</h2><p className="muted">Things to sort out right now, worst first.</p></div>

      {!top ? (
        <div className="card flex items-center gap-4 border-emerald-500/40 bg-emerald-500/10">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-emerald-500 text-white"><Icon name="check" size={24} /></span>
          <div><div className="text-lg font-bold">Nothing is blocking you</div><div className="text-sm text-[var(--muted)]">Every house has a zone and crew, everyone&apos;s paid, no open problems.</div></div>
        </div>
      ) : (
        <div className={`relative overflow-hidden rounded-2xl border-2 p-5 ${top.level === "red" ? "border-red-500/50 bg-red-500/10" : "border-amber-400/60 bg-amber-400/15"}`}>
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">Fix this first</div>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-lg font-black ${top.level === "red" ? "bg-red-500 text-white" : "bg-amber-400 text-amber-950"}`}>!</span>
            <div className="min-w-0 flex-1"><div className="text-xl font-bold">{top.title}</div><div className="text-sm text-[var(--text-2)]">{top.why}</div></div>
            <Link href={top.href} className="btn-primary py-2">{top.fix}</Link>
          </div>
          {top.items && top.items.length > 0 && <p className="mt-3 text-sm text-[var(--text-2)]">{top.items.slice(0, 8).join(" · ")}{top.items.length > 8 ? ` + ${top.items.length - 8} more` : ""}</p>}
        </div>
      )}

      {issues.length > 1 && (
        <section className="space-y-2">
          <div className="flex items-baseline justify-between"><h2 className="h2">Everything else</h2><span className="text-sm text-[var(--muted)]">{reds} urgent · {issues.length - reds} to watch</span></div>
          <ul className="space-y-2">
            {issues.slice(1).map((i) => (
              <li key={i.key}>
                <Link href={i.href} className="card flex items-center gap-3 transition-colors hover:border-[var(--border-strong)]">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-black ${i.level === "red" ? "bg-red-500 text-white" : "bg-amber-400 text-amber-950"}`}>!</span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{i.title}</div>
                    <div className="truncate text-xs text-[var(--muted)]">{i.why}{i.items?.length ? ` · ${i.items.slice(0, 4).join(", ")}${i.items.length > 4 ? "…" : ""}` : ""}</div>
                  </div>
                  <span className="hidden shrink-0 text-sm font-semibold text-[var(--accent-text)] sm:inline">{i.fix} ›</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
