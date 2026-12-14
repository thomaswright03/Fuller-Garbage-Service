import Link from "next/link";
import Icon from "@/components/Icon";
import { requireOwner } from "@/lib/auth";
import { logout } from "../../actions";

const KNOCKING = [
  { href: "/leaderboard", icon: "trophy", t: "Leaderboard", d: "Who's knocking the most doors and signing the most" },
  { href: "/money", icon: "dollar", t: "Royalties", d: "What each knocker has earned, and record payouts" },
  { href: "/turf", icon: "map", t: "Turf", d: "Draw neighborhoods and give them to knockers" },
];
const LINKS = [
  { href: "/crew", icon: "truck", t: "Crew today", d: "Tonight's and today's stops, in driving order" },
  { href: "/crew/dispatch", icon: "flag", t: "Dispatch", d: "Who's out, how far along, skipped stops, move a stop" },
  { href: "/leads", icon: "clipboard", t: "Leads", d: "Every door you've knocked" },
  { href: "/results", icon: "chart", t: "Results", d: "Door knocking and money stats" },
  { href: "/team", icon: "users", t: "Team", d: "Employees, logins and commission" },
  { href: "/profile", icon: "user", t: "Profile", d: "Payouts, personal stats, username and password" },
];

export const metadata = { title: "More" };

export default async function More() {
  await requireOwner();
  return (
    <div className="space-y-3">
      <h1 className="h1">More</h1>
      <h2 className="h2 pt-1">Door knocking</h2>
      {KNOCKING.map((l) => (
        <Link key={l.href} href={l.href} className="card flex items-center gap-3">
          <span className="grid place-items-center h-10 w-10 shrink-0 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-2)]"><Icon name={l.icon} size={19} /></span>
          <span><span className="font-semibold block">{l.t}</span><span className="muted">{l.d}</span></span>
        </Link>
      ))}
      <h2 className="h2 pt-2">Everything else</h2>
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className="card flex items-center gap-3">
          <span className="grid place-items-center h-10 w-10 shrink-0 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-2)]"><Icon name={l.icon} size={19} /></span>
          <span><span className="font-semibold block">{l.t}</span><span className="muted">{l.d}</span></span>
        </Link>
      ))}
      <form action={logout}><button className="btn-secondary w-full">Log out</button></form>
    </div>
  );
}
