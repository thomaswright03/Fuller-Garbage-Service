import Link from "next/link";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { ownerSettings } from "@/lib/owner";
import { ownerControlsOpen, pinOn } from "@/lib/pin";
import { SWITCHES, SWITCH_LABEL, switches } from "@/lib/switches";
import { FAILURE_LABEL, autopayMissing, openFailures } from "@/lib/failures";
import { LATEST_UPDATE } from "@/lib/latestUpdate";
import { TZ, prettyDate } from "@/lib/util";
import ThemePicker from "@/components/ThemePicker";
import OwnerSettingsForm from "@/components/OwnerSettingsForm";
import SafetySwitches from "@/components/SafetySwitches";
import PinUnlock from "@/components/PinUnlock";
import { dismissAutopayMissing, dismissFailure, logout } from "@/app/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

const when = (d: Date | string) => new Date(d).toLocaleString("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default async function OwnerSettingsPage() {
  const me = await requireOwner();
  const s = await ownerSettings();
  const sql = await db();
  // Owner-only controls: nothing about them is read or shown until the owner PIN has been entered.
  const open = await ownerControlsOpen(me.id);
  const sw = open ? await switches() : null;
  const changed = open ? await sql<{ key: string; value: string }[]>`select key, value from settings where key in ${sql(SWITCHES.map((k) => `stop_${k}_changed`))}` : [];
  const changedText = (k: string) => {
    try { const c = JSON.parse(changed.find((r) => r.key === `stop_${k}_changed`)?.value || "null"); return c ? `${when(c.at)} by ${c.by}` : null; } catch { return null; }
  };
  const failed = open ? await openFailures() : [];
  const noAutopay = open ? await autopayMissing() : [];
  return (
    <div className="space-y-4 max-w-2xl">
      <h1 className="h1">Settings</h1>

      <section className="card space-y-3" aria-labelledby="latest-update">
        <div><h2 className="h2" id="latest-update">Latest Update</h2><p className="muted">{prettyDate(LATEST_UPDATE.date)} · what changed in the most recent round of work.</p></div>
        <div>
          <h3 className="text-sm font-bold">Frontend changes</h3>
          {LATEST_UPDATE.frontend.length ? <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-[var(--text-2)]">{LATEST_UPDATE.frontend.map((l) => <li key={l}>{l}</li>)}</ul> : <p className="text-sm text-[var(--text-2)]">No frontend changes in this round.</p>}
        </div>
        {LATEST_UPDATE.other.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-bold">Everything else ({LATEST_UPDATE.other.length})</summary>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-[var(--text-2)]">{LATEST_UPDATE.other.map((l) => <li key={l}>{l}</li>)}</ul>
          </details>
        )}
      </section>

      {!open && (pinOn() ? <PinUnlock what="the stop switches, the list of things that failed and the status page" /> : (
        <section className="card"><h2 className="h2">Owner controls are locked</h2><p className="muted">The stop switches and the list of things that failed need the owner PIN, and no PIN is set yet. Add a 4-digit PIN in Vercel (setting name PIN) and they will show here.</p></section>
      ))}
      {open && sw && (<>
      <section className="card space-y-3" aria-labelledby="needs-a-look">
        <div><h2 className="h2" id="needs-a-look">Needs a look{failed.length + noAutopay.length > 0 ? ` · ${failed.length + noAutopay.length}` : ""}</h2><p className="muted">Card payment messages, emails and texts that failed on their own. Payment problems are also emailed to the owners.</p></div>
        {failed.length + noAutopay.length === 0 && <p className="rounded-xl bg-[var(--surface-2)] px-3 py-4 text-center text-sm font-medium">Nothing has failed. Payments, emails and texts are going through.</p>}
        <ul className="space-y-2">
          {noAutopay.map((c) => (
            <li key={`a${c.id}`} className="rounded-xl border border-amber-500/50 p-3">
              <div className="font-semibold">Autopay didn&apos;t start for {c.name}</div>
              <p className="text-sm text-[var(--text-2)]">They paid on {prettyDate(c.paid_on)} and ticked autopay, but no autopay is running. Ask them to turn it on from their account, or check Stripe.</p>
              <div className="mt-2 flex gap-2">
                <Link href={`/owner/customers/${c.id}`} className="btn-secondary py-1.5 text-sm">Open customer</Link>
                <form action={dismissAutopayMissing}><input type="hidden" name="id" value={c.id} /><button className="btn-secondary py-1.5 text-sm">Checked, dismiss</button></form>
              </div>
            </li>
          ))}
          {failed.map((f) => (
            <li key={f.id} className="rounded-xl border border-red-500/40 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="font-semibold">{FAILURE_LABEL[f.kind] ?? f.kind}</span><span className="text-xs text-[var(--muted)]">{when(f.created_at)}</span></div>
              <p className="text-sm text-[var(--text-2)]">{f.what}</p>
              {f.error && <p className="mt-1 break-words text-xs text-[var(--muted)]">What the system said: {f.error}</p>}
              <div className="mt-2 flex gap-2">
                {f.client_id && <Link href={`/owner/customers/${f.client_id}`} className="btn-secondary py-1.5 text-sm">Open {f.client_name || "customer"}</Link>}
                <form action={dismissFailure}><input type="hidden" name="id" value={f.id} /><button className="btn-secondary py-1.5 text-sm">Dismiss</button></form>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-[var(--muted)]">To send a customer their sign-up link again, open the customer and tap &quot;Send the sign-up link&quot;.</p>
      </section>

      <section className="card space-y-3" aria-labelledby="stop-switches">
        <div><h2 className="h2" id="stop-switches">Stop switches</h2><p className="muted">If something is charging or messaging customers wrongly, stop it here. It works at once, and you can start it again the same way.</p></div>
        <SafetySwitches locked={false} rows={SWITCHES.map((k) => ({ key: k, ...SWITCH_LABEL[k], stopped: sw[k], changed: changedText(k) }))} />
      </section>

      <section className="card flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-56"><h2 className="h2">Status page</h2><p className="muted">Is every part of the service working right now? It has its own sign-in and asks for the owner PIN.</p></div>
        <a href="/admin" className="btn-secondary py-2">Open status page</a>
      </section>
      </>)}

      <OwnerSettingsForm s={s} />
      <div className="card space-y-3"><div><h2 className="h2">Look</h2><p className="muted">Light or dark. Saved on this device.</p></div><ThemePicker /></div>
      <div className="card flex items-center justify-between gap-3">
        <div><h2 className="h2">Signed in as</h2><p className="muted">{me.name} · owner</p></div>
        <form action={logout}><button className="btn-secondary py-2">Log out</button></form>
      </div>
    </div>
  );
}
