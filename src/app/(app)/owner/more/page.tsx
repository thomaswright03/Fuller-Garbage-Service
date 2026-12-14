import { bottlenecks } from "@/lib/bottleneck";
import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { OWNER_PORTAL } from "@/lib/ownerNav";
import { stragglerCount } from "@/lib/zones";
import { statusAlerts } from "@/lib/crewStatus";
import Icon from "@/components/Icon";

export const metadata = { title: "More" };

/** Phone: everything that doesn't fit in the bottom bar. */
export default async function OwnerMore() {
  const me = await requireOwner();
  const unstaffed = (await statusAlerts(me)).total, stragglers = await stragglerCount();
  const blocked = (await bottlenecks()).length;
  return (
    <div className="space-y-4">
      <h1 className="h1">More</h1>
      {OWNER_PORTAL.map((g, i) => (
        <section key={i} className="space-y-1.5">
          {g.title && <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">{g.title}</h2>}
          <ul className="card p-0 divide-y divide-[var(--border)] overflow-hidden">
            {g.items.map((it) => (
              <li key={it.href}>{(() => {
                const warnN = it.href === "/owner/crew/status" ? unstaffed : it.href === "/owner/bottleneck" ? blocked : it.href === "/owner/zones" ? stragglers : 0;
                const warn = warnN > 0;
                const inner = <><Icon name={it.icon} size={18} className="text-[var(--muted)]" /><span className="flex-1 font-medium">{it.label}</span>{warn && <span className="rounded-full bg-amber-400 px-2 text-xs font-bold text-amber-950">{warnN} to fix</span>}<Icon name="chevronRight" size={16} className="text-[var(--muted)]" /></>;
                const cls = `flex items-center gap-3 px-4 py-3 hover:bg-[var(--surface-2)] ${warn ? "bg-amber-400/20" : ""}`;
                // The "work as me" tabs sign you into that portal, so they must not be prefetched.
                return it.href.startsWith("/owner/go/") ? <a href={it.href} className={cls}>{inner}</a> : <Link href={it.href} className={cls}>{inner}</Link>;
              })()}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
