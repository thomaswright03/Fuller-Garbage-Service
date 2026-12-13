"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/actions";

const roleLabel: Record<string, string> = { owner: "Owner", knocker: "Door knocker", employee: "Can crew" };

type Item = { href: string; label: string; icon: string };
type Group = { title?: string; items: Item[] };

const NEW_CUSTOMER: Item = { href: "/clients/new", label: "New customer", icon: "➕" };
const SETTINGS: Item = { href: "/settings", label: "Settings", icon: "⚙️" };

function groupsFor(role: string): Group[] {
  if (role === "owner") {
    return [
      { items: [{ href: "/", label: "Today", icon: "🏠" }, { href: "/map", label: "Map", icon: "🗺️" }, NEW_CUSTOMER, { href: "/clients", label: "Clients", icon: "👥" }] },
      { title: "Door knocking", items: [
        { href: "/knock", label: "Knock", icon: "🚪" },
        { href: "/comebacks", label: "Come-backs", icon: "🔁" },
        { href: "/stats", label: "Knocking stats", icon: "📈" },
        { href: "/money", label: "Royalties", icon: "💵" },
        { href: "/turf", label: "Turf", icon: "📍" },
        { href: "/pitch", label: "Pitch sheet", icon: "🗣️" },
        { href: "/leads", label: "Leads", icon: "📋" },
      ] },
      { title: "Can crew", items: [{ href: "/route", label: "Route", icon: "🛻" }, { href: "/team", label: "Team", icon: "🧑‍🤝‍🧑" }] },
      { items: [{ href: "/results", label: "Results", icon: "📊" }, { href: "/me", label: "Profile", icon: "👤" }, SETTINGS] },
    ];
  }
  if (role === "knocker") {
    return [
      { items: [{ href: "/knock", label: "Knock (Map)", icon: "🗺️" }, NEW_CUSTOMER, { href: "/comebacks", label: "Come-backs", icon: "🔁" }, { href: "/stats", label: "Stats", icon: "📈" }, { href: "/pitch", label: "Pitch", icon: "🗣️" }] },
      { items: [{ href: "/money", label: "Profile & money", icon: "👤" }, SETTINGS] },
    ];
  }
  return [
    { items: [{ href: "/", label: "Today", icon: "🏠" }, { href: "/route", label: "Route", icon: "🛻" }] },
    { items: [{ href: "/me", label: "Profile", icon: "👤" }, SETTINGS] },
  ];
}

/** Left sidebar (computer screens). On a phone the bottom bar is used instead. */
export default function Sidebar({ role, name }: { role: string; name: string }) {
  const path = usePathname();
  const groups = groupsFor(role);
  const all = groups.flatMap((g) => g.items);
  // The most specific link wins, so /clients/new doesn't also light up Clients.
  const current = all.filter((i) => i.href === "/" ? path === "/" : path === i.href || path.startsWith(i.href + "/")).sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <aside className="hidden md:flex fixed inset-y-0 left-0 w-56 z-[1000] flex-col bg-white border-r border-gray-200 p-3 overflow-y-auto">
      <Link href="/" className="px-3 py-4">
        <div className="font-bold text-green-700 leading-tight">Fuller Garbage Service</div>
        <div className="muted">{roleLabel[role] || role}</div>
      </Link>
      <nav className="flex-1 mt-2 space-y-3">
        {groups.map((g, gi) => (
          <div key={gi} className="space-y-1">
            {g.title && <div className="px-3 pt-1 text-xs font-semibold uppercase tracking-wide text-gray-500">{g.title}</div>}
            {g.items.map((it) => (
              <Link key={it.href + it.label} href={it.href} className={`flex items-center gap-3 rounded-xl px-3 py-2 font-medium ${current === it ? "bg-green-100 text-green-800" : "text-gray-700 hover:bg-gray-100"}`}>
                <span className="text-lg">{it.icon}</span>{it.label}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="border-t border-gray-200 pt-3 px-1">
        <div className="muted px-2 pb-2 truncate">{name}</div>
        <form action={logout}><button className="btn-secondary w-full py-2 text-sm">Log out</button></form>
      </div>
    </aside>
  );
}
