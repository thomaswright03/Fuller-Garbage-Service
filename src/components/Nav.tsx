"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Icon from "./Icon";

const OWNER = [
  { href: "/", label: "Today", icon: "home" },
  { href: "/knock", label: "Knock", icon: "door" },
  { href: "/clients", label: "Clients", icon: "users" },
  { href: "/map", label: "Map", icon: "map" },
  { href: "/more", label: "More", icon: "more" },
];
const OWNER_PORTAL = [
  { href: "/owner/zones", label: "Zones", icon: "map" },
  { href: "/owner/knocking", label: "Pins", icon: "pin" },
  { href: "/owner/leaderboard", label: "Leaders", icon: "trophy" },
  { href: "/owner/more", label: "More", icon: "more" },
];
function employee(payType: string) {
  return [
    { href: "/crew", label: "Today", icon: "truck" },
    { href: "/crew/map", label: "Map", icon: "map" },
    ...(payType === "hourly" ? [{ href: "/crew/clock", label: "Clock", icon: "clock" }] : []),
    { href: "/crew/profile", label: "Profile", icon: "user" },
    { href: "/crew/settings", label: "Settings", icon: "settings" },
  ];
}

// Same items as the door knocking sidebar on a computer.
const KNOCKER = [
  { href: "/knock", label: "Map", icon: "map" },
  { href: "/customers", label: "Customers", icon: "customers" },
  { href: "/leaderboard", label: "Leaders", icon: "trophy" },
  { href: "/profile", label: "Profile", icon: "user" },
];

export default function Nav({ role, payType = "none", portal = "main", ownerView = false, unstaffed = 0, stragglers = 0 }: { role: string; payType?: string; portal?: string; ownerView?: boolean; unstaffed?: number; stragglers?: number }) {
  const path = usePathname();
  // Leaving "work as me" needs a full page load so the server sees the owner portal again.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  const toOwner = (e: React.MouseEvent) => { e.preventDefault(); location.assign("/owner"); };
  // An owner working as a knocker / crew member: same bar, Pay swapped for a way back to the owner portal.
  const back = { href: "/owner", label: "Owner", icon: "arrowLeft" };
  const items = ownerView || (role === "owner" && portal !== "owner")
    ? portal === "crew" ? [...employee("none").filter((i) => i.href !== "/crew/profile/payouts"), back] : [...KNOCKER.filter((i) => i.href !== "/profile"), back]
    : portal === "owner" ? OWNER_PORTAL : role === "owner" ? OWNER : role === "knocker" ? KNOCKER : employee(payType);
  // The most specific link wins, so /crew/map doesn't also light up Today.
  const current = items.filter((i) => (i.href === "/" ? path === "/" : path === i.href || path.startsWith(i.href + "/"))).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav className="bottom-bar md:hidden fixed bottom-0 inset-x-0 z-[1000] border-t pb-[env(safe-area-inset-bottom)]">
      <ul className="flex max-w-3xl mx-auto px-1">
        {items.map((it) => {
          const active = it.href === current;
          return (
            <li key={it.href} className="flex-1">
              <Link href={it.href} prefetch={it.href === "/owner" ? false : undefined} onClick={it.href === "/owner" && ownerView ? toOwner : undefined} className={`relative flex flex-col items-center gap-0.5 pt-2 pb-1.5 text-[0.68rem] font-medium transition-colors ${active ? "text-[var(--accent-text)]" : "text-[var(--muted)]"}`}>
                <span className={`grid place-items-center h-7 w-12 rounded-full transition-all duration-200 ${active ? "bg-[var(--accent-soft)]" : ""}`}><Icon name={it.icon} size={19} strokeWidth={active ? 2 : 1.75} /></span>
                {it.href === "/owner/more" && unstaffed > 0 && <span className="absolute right-[calc(50%-1.4rem)] top-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-[var(--surface)]" aria-label="Status page needs a look" />}
                {it.href === "/owner/zones" && stragglers > 0 && <span className="absolute right-[calc(50%-1.7rem)] top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-amber-400 px-1 text-xs font-bold text-amber-950 ring-2 ring-[var(--surface)]" aria-label={`${stragglers} houses need a zone`}>{stragglers}</span>}
                {it.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
