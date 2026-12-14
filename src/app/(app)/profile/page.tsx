import Link from "next/link";
import Icon from "@/components/Icon";
import { isCrewSide, isOwnerView, requireUser } from "@/lib/auth";
import { logout } from "../../actions";
import ThemePicker from "@/components/ThemePicker";

export const metadata = { title: "Profile" };

export default async function Profile() {
  const me = await requireUser();
  const crew = me.role === "employee" || (await isCrewSide());
  const ownerView = await isOwnerView();
  const base = crew ? "/crew/profile" : "/profile";
  const pages = [
    { href: `${base}/payouts`, icon: "dollar", t: "Payouts", d: me.role === "knocker" ? "What you're owed, customers you signed, and how you get paid" : "Your pay, hours and zones" },
    { href: `${base}/stats`, icon: "chart", t: "Personal Stats", d: crew ? "Stops done, cans moved, streak and the last 14 days" : "Doors, signups, close rate and the last 14 days" },
    { href: `${base}/account`, icon: "lock", t: "Username and Password", d: `Signed in as ${me.username}` },
  ].filter((p) => !(ownerView && p.href.endsWith("/payouts")));
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Profile</h1>
        <p className="muted">{me.name}</p>
      </div>
      <div className="card p-0 divide-y overflow-hidden">
        {pages.map((p) => (
          <Link key={p.href} href={p.href} className="flex items-center gap-3 px-4 py-3.5 hover:bg-[var(--surface-hover)] transition-colors">
            <span className="grid place-items-center h-9 w-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] shrink-0"><Icon name={p.icon} size={18} /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{p.t}</span>
              <span className="block muted truncate">{p.d}</span>
            </span>
            <span className="text-[var(--muted)]">›</span>
          </Link>
        ))}
      </div>
      {!crew && (
        <div className="card space-y-3">
          <div><h2 className="h2">How the app looks</h2><p className="muted">Light or dark. It&apos;s saved on this phone.</p></div>
          <ThemePicker />
        </div>
      )}
      {ownerView ? <a href="/owner" className="btn-secondary w-full">Back to owner</a> : <form action={logout}><button className="btn-secondary w-full">Log out</button></form>}
    </div>
  );
}
