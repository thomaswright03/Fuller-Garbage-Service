import { redirect } from "next/navigation";
import BrandLogo from "@/components/BrandLogo";
import { currentAdmin } from "@/lib/admin";
import { runChecks, type Fn, type Status, type Tier } from "@/lib/health";
import { TZ } from "@/lib/util";
import { adminSignOut } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Status" };

const WORD: Record<Status, string> = { ok: "OK", warning: "Warning", down: "Down", unknown: "Unknown" };
const TONE: Record<Status, string> = {
  ok: "bg-green-700 text-white",
  warning: "bg-amber-500 text-black",
  down: "bg-red-600 text-white",
  unknown: "bg-slate-500 text-white",
};
const GROUPS: { tier: Tier; title: string; about: string }[] = [
  { tier: "important", title: "Important", about: "What the business runs on. If one is down, the service is failing its job." },
  { tier: "key", title: "Key", about: "The outside services and messages that support them." },
  { tier: "basic", title: "Basic", about: "The plumbing: database, sign-in, backups, stop switches and the version that is live." },
];
const at = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never");

function Pill({ s, big }: { s: Status; big?: boolean }) {
  return <span className={`inline-block shrink-0 rounded-full font-bold ${TONE[s]} ${big ? "px-4 py-1.5 text-base" : "px-2.5 py-0.5 text-xs"}`}>{WORD[s]}</span>;
}

function Row({ f }: { f: Fn }) {
  return (
    <li className="rounded-xl border border-[var(--border)] p-3">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 font-semibold">{f.name}</span>
        <Pill s={f.status} />
      </div>
      {f.detail && <p className="mt-1 text-sm text-[var(--text-2)]">{f.detail}</p>}
      <p className="mt-1 text-xs text-[var(--muted)]">
        Last checked {at(f.last_checked)} · Last success {at(f.last_success)}
        {f.next_expected_run ? ` · Next payday ${at(f.next_expected_run)}` : ""}
      </p>
    </li>
  );
}

/** Is every part of the service working right now? Admin sign-in only (its own account plus the owner PIN). */
export default async function AdminStatusPage() {
  const admin = await currentAdmin();
  if (!admin) redirect("/admin/login");
  const r = await runChecks();
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4 pb-12">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3"><BrandLogo size={36} /><div><div className="font-bold leading-tight">{r.product}</div><div className="text-xs text-[var(--muted)]">Status page · {admin.username}</div></div></div>
        <form action={adminSignOut}><button className="btn-secondary py-2 text-sm">Sign out</button></form>
      </header>
      <section className="card flex flex-wrap items-center justify-between gap-3" aria-label="Overall status">
        <div><h1 className="h1">Overall status</h1><p className="muted">Checked {at(r.checked_at)} (Phoenix time). The worst status of anything under Important.</p></div>
        <Pill s={r.overall} big />
      </section>
      {GROUPS.map((g) => (
        <section key={g.tier} className="card space-y-3" aria-labelledby={`g-${g.tier}`}>
          <div><h2 className="h2" id={`g-${g.tier}`}>{g.title}</h2><p className="muted">{g.about}</p></div>
          <ul className="space-y-2">{r.functions.filter((f) => f.tier === g.tier).map((f) => <Row key={f.name} f={f} />)}</ul>
        </section>
      ))}
      <p className="text-center text-xs text-[var(--muted)]">Every status is a check made when this page loaded. Reload to check again. The same data is at <a className="underline" href="/admin/status.json">/admin/status.json</a>.</p>
    </main>
  );
}
