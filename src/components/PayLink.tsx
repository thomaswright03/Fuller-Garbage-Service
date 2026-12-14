"use client";
import { useState } from "react";

/** Where a payment goes: copy the handle, and for apps with payment links, open the app with the amount filled in. */
export default function PayLink({ method, handle, amount, note }: { method: string | null; handle: string | null; amount?: number; note?: string }) {
  const [copied, setCopied] = useState(false);
  if (!method) return <span className="text-amber-600">No payment method yet</span>;
  const h = (handle || "").trim();
  const bare = h.replace(/^[@$]/, "");
  const amt = amount && amount > 0 ? amount.toFixed(2) : "";
  const who = encodeURIComponent(bare);
  let url: string | null = null;
  if (bare && method === "Venmo") url = "https://venmo.com/" + who + "?txn=pay" + (amt ? "&amount=" + amt : "") + (note ? "&note=" + encodeURIComponent(note) : "");
  else if (bare && method === "PayPal" && !bare.includes("@")) url = "https://paypal.me/" + who + (amt ? "/" + amt : "");
  else if (bare && method === "Cash App") url = "https://cash.app/%24" + who + (amt ? "/" + amt : "");
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span><b className="text-[var(--text)]">{method}</b>{h ? ` · ${h}` : ""}</span>
      {h && <button type="button" className="font-semibold text-[var(--accent-text)]" onClick={async () => { await navigator.clipboard.writeText(h); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied" : "Copy"}</button>}
      {url && amt && <a href={url} target="_blank" rel="noreferrer" className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 font-semibold text-white">Pay with {method}</a>}
    </span>
  );
}
