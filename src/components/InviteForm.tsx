"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { createInvite } from "@/app/actions";
import Icon from "./Icon";

const fullName = (f: FormData) => `${String(f.get("first_name") || "").trim()} ${String(f.get("last_name") || "").trim()}`.trim();
type Opt = { id: number; name: string; color: string };

const CREW_PAY = [
  ["per_zone", "Per zone run", "$ per run"],
  ["per_can", "Per house", "$ per house"],
  ["hourly", "Hourly", "$ per hour"],
] as const;

/** Owner: set up a new hire (can crew or door knocker) and make the sign-up link to text them. */
export default function InviteForm({ zones, turfs, runPay }: { zones: Opt[]; turfs: Opt[]; runPay: number }) {
  const [role, setRole] = useState<"employee" | "knocker" | "owner">("employee");
  const [pay, setPay] = useState<string>("per_zone");
  const [picked, setPicked] = useState<number[]>([]);
  const [err, setErr] = useState("");
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const [copied, setCopied] = useState("");
  const [pending, start] = useTransition();

  function submit(f: FormData) {
    setErr("");
    start(async () => {
      const r = await createInvite({
        role, name: fullName(f), phone: String(f.get("phone") || ""), email: String(f.get("email") || ""),
        pay_type: pay, rate: Number(f.get("rate") || 0), first: Number(f.get("first") || 0), monthly: Number(f.get("monthly") || 0),
        zone_ids: role === "employee" ? picked : [], turf_ids: role === "knocker" ? picked : [], note: String(f.get("note") || ""), equity: role === "owner" && f.get("equity") ? Number(f.get("equity")) : undefined,
      });
      if (r.error || !r.token) return setErr(r.error || "Couldn't make the link.");
      setName(fullName(f));
      setLink(`${location.origin}/join/${r.token}`);
    });
  }
  const text = `Hi ${name.split(" ")[0]}! Welcome to The Garbage Service. Sign up here to get started (link works for 7 days): ${link}`;
  const copy = async (t: string, what: string) => { await navigator.clipboard.writeText(t); setCopied(what); setTimeout(() => setCopied(""), 1800); };

  if (link) return (
    <div className="card space-y-4">
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-[var(--accent)] text-white"><Icon name="check" size={22} /></span>
        <div><h2 className="h2">Link ready for {name}</h2><p className="text-sm text-[var(--muted)]">Text it to them. It works once, for 7 days.</p></div>
      </div>
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 font-mono text-sm break-all">{link}</div>
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" className="btn-primary" onClick={() => copy(link, "link")}>{copied === "link" ? "Copied!" : "Copy link"}</button>
        <button type="button" className="btn-secondary" onClick={() => copy(text, "text")}>{copied === "text" ? "Copied!" : "Copy text message"}</button>
      </div>
      <div className="rounded-xl bg-[var(--surface-2)] p-3 text-sm text-[var(--text-2)]">{text}</div>
      <Link href="/owner/people" className="block text-center text-sm font-semibold text-[var(--accent-text)]">Back to Employees</Link>
    </div>
  );

  const opts = role === "employee" ? zones : turfs;
  return (
    <form action={submit} className="space-y-4">
      <div className="card space-y-3">
        <span className="label">What will they do?</span>
        <div className="grid grid-cols-3 gap-2">
          {([["employee", "Can crew", "truck", "Cans to the curb and back"], ["knocker", "Door knocker", "door", "Signs up new customers"], ["owner", "Owner", "lock", "Full access to this owner portal"]] as const).map(([v, l, ic, d]) => (
            <button key={v} type="button" onClick={() => { setRole(v); setPicked([]); }} aria-pressed={role === v}
              className={`rounded-2xl border-2 p-3 text-left transition-colors ${role === v ? "border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))]" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>
              <Icon name={ic} size={20} className={role === v ? "text-[var(--accent-text)]" : "text-[var(--muted)]"} />
              <div className="mt-1 font-semibold">{l}</div><div className="text-xs text-[var(--muted)]">{d}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="card space-y-3">
        <h2 className="h2">About them</h2>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="iv-first-name">First name</label><input id="iv-first-name" name="first_name" className="input" required maxLength={40} autoComplete="off" /></div>
          <div><label className="label" htmlFor="iv-last-name">Last name</label><input id="iv-last-name" name="last_name" className="input" required maxLength={40} autoComplete="off" /></div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="iv-phone">Phone (optional)</label><input id="iv-phone" name="phone" inputMode="tel" className="input" placeholder="(602) 555-0100" /></div>
          <div><label className="label" htmlFor="iv-email">Email (optional)</label><input id="iv-email" name="email" type="email" className="input" /></div>
        </div>
      </div>

      {role === "owner" ? (
        <div className="card space-y-3">
          <h2 className="h2">Ownership</h2>
          <div><label className="label" htmlFor="iv-equity">Ownership % (optional)</label><input id="iv-equity" name="equity" inputMode="decimal" className="input" placeholder="e.g. 50" /></div>
          <p className="text-xs text-[var(--muted)]">Owners see and change everything here: customers, crew, pay and settings. Only send this to a real co-owner.</p>
        </div>
      ) : (<>
      <div className="card space-y-3">
        <h2 className="h2">Pay</h2>
        {role === "employee" ? (
          <>
            <div className="flex flex-wrap gap-2">
              {CREW_PAY.map(([v, l]) => (
                <button key={v} type="button" onClick={() => setPay(v)} aria-pressed={pay === v}
                  className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${pay === v ? "border-transparent bg-[var(--accent)] text-white" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>{l}</button>
              ))}
            </div>
            {pay === "per_zone"
              ? <p className="text-sm text-[var(--muted)]">Zone runs pay <b className="text-[var(--text)]">${runPay}</b> each for everyone (change it in Settings).</p>
              : <div><label className="label" htmlFor="iv-rate">{CREW_PAY.find((p) => p[0] === pay)?.[2]}</label><input id="iv-rate" name="rate" inputMode="decimal" className="input" required defaultValue={pay === "hourly" ? "18" : "1"} /></div>}
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label" htmlFor="iv-first">$ per new customer</label><input id="iv-first" name="first" inputMode="decimal" className="input" defaultValue="10" /></div>
              <div><label className="label" htmlFor="iv-monthly">Then $ per month they stay</label><input id="iv-monthly" name="monthly" inputMode="decimal" className="input" defaultValue="0" /></div>
            </div>
            <p className="text-xs text-[var(--muted)]">0 per month = paid once per signup. Same number in both = a monthly royalty.</p>
          </>
        )}
      </div>

      <div className="card space-y-2">
        <h2 className="h2">{role === "employee" ? "Zones (optional)" : "Knocking area (optional)"}</h2>
        {opts.length === 0 && <p className="text-sm text-[var(--muted)]">None yet. You can assign one later.</p>}
        <div className="flex flex-wrap gap-1.5">
          {opts.map((o) => {
            const on = picked.includes(o.id);
            return (
              <button key={o.id} type="button" aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== o.id) : [...picked, o.id])}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${on ? "border-transparent bg-[var(--accent)] text-white" : "border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--surface-2)]"}`}>
                <span className="h-2.5 w-2.5 rounded-full ring-1 ring-white/70" style={{ background: o.color }} />{o.name}
              </button>
            );
          })}
        </div>
        <div><label className="label" htmlFor="iv-note">Note to yourself (optional)</label><input id="iv-note" name="note" className="input" placeholder="e.g. starts Monday" /></div>
      </div>
      </>)}

      {err && <p className="rounded-xl bg-red-500/10 px-3 py-2 text-sm font-medium text-red-600">{err}</p>}
      <button className="btn-primary w-full py-3 text-base" disabled={pending}>{pending ? "Making link…" : "Create link"}</button>
    </form>
  );
}
