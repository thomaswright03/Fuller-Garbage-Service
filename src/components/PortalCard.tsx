"use client";
import { useState, useTransition } from "react";
import Icon from "./Icon";
import { ownerStopAutopay, sendPortalLink } from "@/app/actions";
import { ask } from "./Ask";

/** Owner's view of a customer's online account: whether they've set it up, autopay, and a way to send the link again. */
export default function PortalCard({ clientId, hasAccount, lastLogin, sentAt, autopay, hasEmail, hasPhone, locked }: { clientId: number; hasAccount: boolean; lastLogin: string | null; sentAt: string | null; autopay: boolean; hasEmail: boolean; hasPhone: boolean; locked: boolean }) {
  const [res, setRes] = useState<{ email?: boolean; sms?: boolean; link?: string; error?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [auto, setAuto] = useState<{ off?: boolean; error?: string }>({});
  const [pending, start] = useTransition();
  const sent = res && !res.error ? [res.email && "email", res.sms && "text"].filter(Boolean).join(" and ") : "";
  return (
    <div className="card space-y-3">
      <h2 className="h2 flex items-center gap-2"><Icon name="user" size={18} className="text-[var(--muted)]" />Customer account</h2>
      <ul className="space-y-1 text-sm">
        <li className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${hasAccount ? "bg-emerald-500" : "bg-amber-500"}`} />{hasAccount ? `Account set up${lastLogin ? ` · last signed in ${lastLogin}` : ""}` : sentAt ? `Link sent ${sentAt}, password not set yet` : "No account yet"}</li>
        <li className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${autopay ? "bg-emerald-500" : "bg-[var(--border-strong)]"}`} />{autopay && !auto.off ? "Card on autopay: charged each month" : "Not on autopay"}</li>
      </ul>
      {autopay && !auto.off && (
        <button type="button" disabled={pending || locked} className="text-sm font-semibold text-[var(--muted)] underline underline-offset-2 hover:text-[var(--text)] disabled:opacity-50"
          onClick={async () => {
            if (!(await ask("Turn this customer's autopay off? Their card won't be charged again. They stay a customer and pay each month themselves.", { yes: "Turn autopay off" }))) return;
            start(async () => { const r = await ownerStopAutopay(clientId); setAuto(r.ok ? { off: true } : { error: r.error }); });
          }}>Turn autopay off</button>
      )}
      {auto.off && <p className="text-sm font-medium text-[var(--accent-text)]">Autopay is off. Their card won&apos;t be charged again.</p>}
      {auto.error && <p role="alert" className="text-sm text-red-600">{auto.error}</p>}
      <p className="text-xs text-[var(--muted)]">They sign in at /my/login with their email or phone number.{!hasEmail && !hasPhone ? " This customer has no email or phone on file, so add one first." : ""}</p>
      {locked && <p className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2.5 text-sm text-[var(--text-2)]">Enter the owner PIN at the bottom of this page to send them the link by text and email.</p>}
      <button type="button" disabled={pending || locked} className="btn-secondary w-full py-2 text-sm disabled:opacity-50"
        onClick={() => start(async () => { setCopied(false); setRes(await sendPortalLink(clientId)); })}>
        {pending ? "Sending…" : hasAccount ? "Send a new sign-in link" : "Send the sign-up link again"}
      </button>
      {res?.error && <p className="text-sm text-red-600">{res.error}</p>}
      {res?.link && (
        <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm">
          <p>{sent ? `Sent by ${sent}.` : "Nothing was sent (no email or text set up for this customer). Copy the link and give it to them:"}</p>
          <div className="flex gap-2">
            <input readOnly value={res.link} aria-label="Sign-up link" className="input min-w-0 flex-1 py-2 text-xs" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn-secondary shrink-0 py-2 text-sm" onClick={async () => { try { await navigator.clipboard.writeText(res.link!); setCopied(true); } catch { /* they can copy by hand */ } }}>{copied ? "Copied" : "Copy"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
