import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { OWNER_PORTAL } from "@/lib/ownerNav";
import Icon from "@/components/Icon";

/** Phone: everything that doesn't fit in the bottom bar. */
export default async function OwnerMore() {
  await requireOwner();
  return (
    <div className="space-y-4">
      <h1 className="h1">More</h1>
      {OWNER_PORTAL.map((g, i) => (
        <section key={i} className="space-y-1.5">
          {g.title && <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">{g.title}</h2>}
          <ul className="card p-0 divide-y divide-[var(--border)] overflow-hidden">
            {g.items.map((it) => (
              <li key={it.href}>{(() => {
                const inner = <><Icon name={it.icon} size={18} className="text-[var(--muted)]" /><span className="flex-1 font-medium">{it.label}</span><Icon name="chevronRight" size={16} className="text-[var(--muted)]" /></>;
                const cls = "flex items-center gap-3 px-4 py-3 hover:bg-[var(--surface-2)]";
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
