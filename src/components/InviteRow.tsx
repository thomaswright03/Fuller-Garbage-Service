"use client";
import { useState, useTransition } from "react";
import { revokeInvite } from "@/app/actions";
import { ask } from "@/components/Ask";

const LOOK: Record<string, string> = {
  pending: "bg-sky-500/15 text-sky-700",
  used: "bg-emerald-500/15 text-emerald-700",
  expired: "bg-[var(--surface-2)] text-[var(--muted)]",
  revoked: "bg-[var(--surface-2)] text-[var(--muted)]",
};
const WORD: Record<string, string> = { pending: "Waiting", used: "Signed up", expired: "Expired", revoked: "Cancelled" };

/** One sign-up link on the Employees page: copy it again, or cancel it. */
export default function InviteRow({ invite }: { invite: { id: number; token: string; role: string; name: string | null; created_at: string; state: string } }) {
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const url = () => `${location.origin}/join/${invite.token}`;
  return (
    <li className="flex flex-wrap items-center gap-2 py-2 text-sm">
      <span className="min-w-0 flex-1"><b>{invite.name || "New hire"}</b> <span className="text-[var(--muted)]">· {invite.role === "employee" ? "can crew" : invite.role === "owner" ? "owner" : "door knocker"} · {new Date(invite.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></span>
      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${LOOK[invite.state]}`}>{WORD[invite.state]}</span>
      {invite.state === "pending" && (
        <>
          <button type="button" className="text-xs font-semibold text-[var(--accent-text)]" onClick={async () => { await navigator.clipboard.writeText(url()); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied" : "Copy link"}</button>
          <button type="button" className="text-xs font-semibold text-red-600" disabled={pending} onClick={async () => { if (await ask("Cancel this sign-up link? It will stop working.", { yes: "Cancel the link", no: "Keep it", danger: true })) start(() => revokeInvite(invite.id)); }}>Cancel</button>
        </>
      )}
    </li>
  );
}
