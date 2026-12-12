import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { logout } from "../../actions";

const LINKS = [
  { href: "/route", icon: "🛻", t: "Route", d: "Tonight's and today's stops, in driving order" },
  { href: "/leads", icon: "📋", t: "Leads", d: "Every door you've knocked" },
  { href: "/results", icon: "📈", t: "Results", d: "Door knocking and money stats" },
  { href: "/team", icon: "🧑‍🤝‍🧑", t: "Team", d: "Employees, logins and commission" },
  { href: "/me", icon: "👤", t: "My account", d: "Change your password" },
];

export default async function More() {
  await requireOwner();
  return (
    <div className="space-y-3">
      <h1 className="h1">More</h1>
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className="card flex items-center gap-3">
          <span className="text-2xl">{l.icon}</span>
          <span><span className="font-semibold block">{l.t}</span><span className="muted">{l.d}</span></span>
        </Link>
      ))}
      <form action={logout}><button className="btn-secondary w-full">Log out</button></form>
    </div>
  );
}
