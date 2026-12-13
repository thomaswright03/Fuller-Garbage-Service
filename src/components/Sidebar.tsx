"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/actions";
import Icon from "./Icon";

const roleLabel: Record<string, string> = { owner: "Owner", knocker: "Door knocker", employee: "Can crew" };

type Item = { href: string; label: string; icon: string };
type Group = { title?: string; items: Item[] };

const NEW_CUSTOMER: Item = { href: "/customers", label: "Customers", icon: "customers" };
const SETTINGS: Item = { href: "/settings", label: "Settings", icon: "settings" };

function groupsFor(role: string): Group[] {
  if (role === "owner") {
    return [
      { items: [{ href: "/", label: "Today", icon: "home" }, { href: "/map", label: "Map", icon: "map" }, NEW_CUSTOMER, { href: "/clients", label: "Clients", icon: "users" }] },
      { title: "Door knocking", items: [
        { href: "/knock", label: "Knock", icon: "door" },
        { href: "/comebacks", label: "Come-backs", icon: "repeat" },
        { href: "/stats", label: "Knocking stats", icon: "chart" },
        { href: "/money", label: "Royalties", icon: "dollar" },
        { href: "/turf", label: "Turf", icon: "pin" },
        { href: "/pitch", label: "Pitch sheet", icon: "message" },
        { href: "/leads", label: "Leads", icon: "clipboard" },
      ] },
      { title: "Can crew", items: [{ href: "/route", label: "Route", icon: "truck" }, { href: "/team", label: "Team", icon: "users" }] },
      { items: [{ href: "/results", label: "Results", icon: "bars" }, { href: "/me", label: "Profile", icon: "user" }, SETTINGS] },
    ];
  }
  if (role === "knocker") {
    return [
      { items: [{ href: "/knock", label: "Map", icon: "map" }, NEW_CUSTOMER, { href: "/comebacks", label: "Come-backs", icon: "repeat" }, { href: "/stats", label: "Stats", icon: "chart" }, { href: "/pitch", label: "Pitch", icon: "message" }] },
      { items: [{ href: "/money", label: "Profile & money", icon: "user" }, SETTINGS] },
    ];
  }
  return [
    { items: [{ href: "/", label: "Today", icon: "home" }, { href: "/route", label: "Route", icon: "truck" }] },
    { items: [{ href: "/me", label: "Profile", icon: "user" }, SETTINGS] },
  ];
}

/** Left sidebar (computer screens). On a phone the bottom bar is used instead. */
export default function Sidebar({ role, name }: { role: string; name: string }) {
  const path = usePathname();
  const groups = groupsFor(role);
  const all = groups.flatMap((g) => g.items);
  // The most specific link wins, so /clients/new doesn't also light up Clients.
  const current = all.filter((i) => i.href === "/" ? path === "/" : path === i.href || path.startsWith(i.href + "/")).sort((a, b) => b.href.length - a.href.length)[0];
  const initials = name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <aside className="sidebar hidden md:flex fixed inset-y-0 left-0 w-60 z-[1000] flex-col border-r px-3 pb-3 overflow-y-auto">
      <Link href="/" className="flex items-center gap-2.5 px-2 h-16 shrink-0">
        <span className="grid place-items-center h-8 w-8 rounded-lg bg-[var(--accent)] text-white shadow-sm"><Icon name="bin" size={17} strokeWidth={2} /></span>
        <span className="leading-tight">
          <span className="block text-[0.9rem] font-semibold tracking-tight">Fuller Garbage</span>
          <span className="block text-[0.72rem] text-[var(--muted)]">{roleLabel[role] || role}</span>
        </span>
      </Link>
      <nav className="flex-1 mt-1 space-y-5">
        {groups.map((g, gi) => (
          <div key={gi} className="space-y-0.5">
            {g.title && <div className="px-2.5 pb-1 text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">{g.title}</div>}
            {g.items.map((it) => {
              const on = current === it;
              return (
                <Link key={it.href + it.label} href={it.href} aria-current={on ? "page" : undefined} className={`side-link group relative flex items-center gap-2.5 rounded-lg px-2.5 h-9 text-[0.875rem] font-medium ${on ? "is-active" : ""}`}>
                  <Icon name={it.icon} size={17} className="shrink-0 opacity-80 group-hover:opacity-100" />
                  {it.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2.5 flex items-center gap-2.5">
        <span className="grid place-items-center h-8 w-8 shrink-0 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] text-xs font-semibold">{initials}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{name}</span>
          <span className="block text-[0.72rem] text-[var(--muted)]">{roleLabel[role] || role}</span>
        </span>
        <form action={logout}>
          <button className="grid place-items-center h-8 w-8 rounded-lg text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)] transition-colors" title="Log out" aria-label="Log out"><Icon name="logout" size={16} /></button>
        </form>
      </div>
    </aside>
  );
}
