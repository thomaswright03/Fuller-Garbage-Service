import Link from "next/link";
import Icon from "@/components/Icon";
import { requireOwner } from "@/lib/auth";
import { logout } from "../../actions";

const KNOCKING = [
  { href: "/comebacks", icon: "repeat", t: "Come-backs", d: "Every come-back house, who has it, and the shared pool" },
  { href: "/stats", icon: "chart", t: "Knocking stats", d: "Goals, stats for anyone, and the leaderboard" },
  { href: "/money", icon: "dollar", t: "Royalties", d: "What each knocker has earned, and record payouts" },
  { href: "/turf", icon: "map", t: "Turf", d: "Draw neighborhoods and give them to knockers" },
  { href: "/pitch", icon: "message", t: "Pitch sheet", d: "The script knockers see. You can edit it" },
];
const LINKS = [
  { href: "/route", icon: "truck", t: "Route", d: "Tonight's and today's stops, in driving order" },
  { href: "/leads", icon: "clipboard", t: "Leads", d: "Every door you've knocked" },
  { href: "/results", icon: "chart", t: "Results", d: "Door knocking and money stats" },
  { href: "/team", icon: "users", t: "Team", d: "Employees, logins and commission" },
  { href: "/me", icon: "user", t: "My account", d: "Change your password" },
];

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
