"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/actions";
import Icon from "./Icon";
import { OWNER_PORTAL } from "@/lib/ownerNav";
import Avatar from "./Avatar";
import BrandLogo from "./BrandLogo";

const roleLabel: Record<string, string> = { owner: "Owner", knocker: "Door knocker", employee: "Can crew" };

type Item = { href: string; label: string; icon: string; children?: Item[] };
type Group = { title?: string; items: Item[] };

const NEW_CUSTOMER: Item = { href: "/customers", label: "Customers", icon: "customers" };
const SETTINGS: Item = { href: "/settings", label: "Settings", icon: "settings" };
function profile(role: string): Item {
  const b = role === "employee" ? "/crew/profile" : "/profile";
  return { href: b, label: "Profile", icon: "user", children: [
    { href: `${b}/payouts`, label: role === "employee" ? "Pay" : "Payouts", icon: "dollar" },
    { href: `${b}/stats`, label: "Personal Stats", icon: "chart" },
    { href: `${b}/account`, label: "Username and Password", icon: "lock" },
  ] };
}


function groupsFor(role: string, payType: string, portal: string, ownerView = false): Group[] {
  if (portal === "owner") return OWNER_PORTAL;
  // An owner using the knocker or crew portal sees exactly what a knocker / crew member sees, minus pay.
  if (ownerView || role === "owner") {
    const g = groupsFor(portal === "crew" ? "employee" : "knocker", "none", portal);
    return g.map((x) => ({ ...x, items: x.items.map((i) => (i.children ? { ...i, children: i.children.filter((c) => !c.href.endsWith("/payouts")) } : i)) }));
  }
  if (role === "owner") {
    return [
      { items: [{ href: "/", label: "Today", icon: "home" }, { href: "/map", label: "Map", icon: "map" }, NEW_CUSTOMER, { href: "/clients", label: "Clients", icon: "users" }] },
      { title: "Door knocking", items: [
        { href: "/knock", label: "Knock", icon: "door" },
        { href: "/leaderboard", label: "Leaderboard", icon: "trophy" },
        { href: "/money", label: "Royalties", icon: "dollar" },
        { href: "/turf", label: "Turf", icon: "pin" },
        { href: "/leads", label: "Leads", icon: "clipboard" },
      ] },
      { title: "Can crew", items: [
        { href: "/crew", label: "Crew today", icon: "truck" },
        { href: "/crew/dispatch", label: "Dispatch", icon: "flag" },
        { href: "/crew/map", label: "Route map", icon: "navigate" },
        { href: "/team", label: "Team", icon: "users" },
      ] },
      { items: [{ href: "/results", label: "Results", icon: "bars" }, profile(role), SETTINGS] },
    ];
  }
  if (role === "knocker") {
    return [
      { items: [{ href: "/knock", label: "Map", icon: "map" }, NEW_CUSTOMER, { href: "/leaderboard", label: "Leaderboard", icon: "trophy" }] },
      { items: [profile(role)] },
    ];
  }
  return [
    { items: [
      { href: "/crew", label: "Today", icon: "truck" },
      { href: "/crew/map", label: "Route map", icon: "map" },
      ...(payType === "hourly" ? [{ href: "/crew/clock", label: "Time clock", icon: "clock" }] : []),
    ] },
    { items: [profile(role), { href: "/crew/settings", label: "Settings", icon: "settings" }] },
  ];
}

/** Left sidebar (computer screens). On a phone the bottom bar is used instead. */
export default function Sidebar({ role, name, avatar, payType = "none", portal = "main", ownerView = false, unstaffed = 0, blocked = 0, stragglers = 0, failed = 0 }: { failed?: number; role: string; name: string; avatar: string | null; payType?: string; portal?: string; ownerView?: boolean; unstaffed?: number; blocked?: number; stragglers?: number }) {
  const path = usePathname();
  const groups = groupsFor(role, payType, portal, ownerView);
  const all = groups.flatMap((g) => g.items.flatMap((i) => [i, ...(i.children || [])]));
  // The most specific link wins, so /clients/new doesn't also light up Clients.
  const current = all.filter((i) => i.href === "/" ? path === "/" : path === i.href || path.startsWith(i.href + "/")).sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <aside className="sidebar hidden md:flex fixed inset-y-0 left-0 w-60 z-[1000] flex-col border-r px-3 pb-3">
      <Link href={portal === "owner" ? "/owner" : ownerView ? (portal === "crew" ? "/crew" : "/knock") : role === "employee" ? "/crew" : "/"} className="flex items-center gap-2.5 px-2 h-16 shrink-0">
        <BrandLogo size={34} className="drop-shadow-sm" />
        <span className="leading-tight">
          <span className="block text-[0.9rem] font-semibold tracking-tight">The Garbage Service</span>
          <span className="block text-[0.72rem] text-[var(--muted)]">{portal === "owner" ? "Owner portal" : ownerView ? (portal === "crew" ? "Can crew" : "Door knocking") : roleLabel[role] || role}</span>
        </span>
      </Link>
      <nav className="flex-1 min-h-0 mt-1 space-y-5 overflow-y-auto">
        {groups.map((g, gi) => (
          <div key={gi} className="space-y-0.5">
            {g.title && <div className="flex items-center gap-1.5 px-2.5 pb-1 text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">{g.title}{g.title === "Operations" && blocked > 0 && <span className="grid h-4 w-4 place-items-center rounded-full bg-amber-400 text-xs font-black text-amber-950" aria-label={`${blocked} bottlenecks`}>!</span>}</div>}
            {g.items.map((it) => {
              const on = current === it;
              const inside = !!it.children && (on || it.children.includes(current!));
              // Status page turns yellow while a run has nobody on it, or something is wrong right now.
              const warnN = it.href === "/owner/crew/status" ? unstaffed : it.href === "/owner/bottleneck" ? blocked : it.href === "/owner/zones" ? stragglers : it.href === "/owner/settings" ? failed : 0;
              const warn = warnN > 0;
              return (
                <div key={it.href + it.label}>
                  {it.href.startsWith("/owner/go/") ? (
                    <a href={it.href} className="side-link group relative flex items-center gap-2.5 rounded-lg px-2.5 h-9 text-[0.875rem] font-medium">
                      <Icon name={it.icon} size={17} className="shrink-0 opacity-80 group-hover:opacity-100" />
                      {it.label}
                      <Icon name="chevronRight" size={14} className="ml-auto opacity-50" />
                    </a>
                  ) : <Link href={it.href} aria-current={on ? "page" : undefined} aria-expanded={it.children ? inside : undefined} className={`side-link group relative flex items-center gap-2.5 rounded-lg px-2.5 h-9 text-[0.875rem] font-medium ${on ? "is-active" : ""} ${warn ? "is-warn" : ""}`} title={warn ? (it.href === "/owner/bottleneck" ? `${blocked} things holding the business back` : it.href === "/owner/zones" ? `${stragglers} ${stragglers === 1 ? "house needs" : "houses need"} a zone` : `${unstaffed} to look at: runs with nobody on them, late runs, skips or open problems`) : undefined}>
                    <Icon name={it.icon} size={17} className="shrink-0 opacity-80 group-hover:opacity-100" />
                    {it.label}
                    {warn && <span className={`ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-amber-400 px-1.5 text-xs font-bold text-amber-950`}>{warnN}</span>}
                    {it.children && <span className={`side-chev ${inside ? "is-open" : ""}`} style={warn ? { marginLeft: 10 } : undefined} aria-hidden />}
                  </Link>}
                  {it.children && (
                    <div className={`side-sub ${inside ? "is-open" : ""}`}>
                      <div className="ml-[1.2rem] pl-2.5 border-l border-[var(--border)] space-y-0.5 py-0.5">
                        {it.children.map((c) => (
                          <Link key={c.href} href={c.href} tabIndex={inside ? undefined : -1} aria-current={current === c || (on && c.href === it.href) ? "page" : undefined} className={`side-link relative flex items-center rounded-lg px-2.5 h-8 text-[0.82rem] font-medium ${current === c || (on && c.href === it.href) ? "is-active" : ""}`}>
                            {c.label}
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </nav>
      {ownerView && (
        <a href="/owner" className="mt-4 flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--text)] text-[var(--surface)] h-10 text-sm font-semibold hover:opacity-90 transition-opacity"><Icon name="arrowLeft" size={15} />Back to owner</a>
      )}
      <div className={`${ownerView ? "mt-2" : "mt-4"} shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2.5 flex items-center gap-2.5`}>
        <Link href={portal === "owner" ? "/owner/profile" : role === "employee" || portal === "crew" ? "/crew/profile" : "/profile"} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg hover:opacity-80" title="Profile">
          <Avatar name={name} src={avatar} className="h-8 w-8 bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{name}</span>
            <span className="block text-[0.72rem] text-[var(--muted)]">{portal === "owner" ? "Owner portal" : roleLabel[role] || role}</span>
          </span>
        </Link>
        {!ownerView && <form action={logout}>
          <button className="grid place-items-center h-8 w-8 rounded-lg text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)] transition-colors" title="Log out" aria-label="Log out"><Icon name="logout" size={16} /></button>
        </form>}
      </div>
    </aside>
  );
}
