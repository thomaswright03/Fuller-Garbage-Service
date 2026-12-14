import Link from "next/link";
import MyShell from "@/components/MyShell";
import { MyStartForm } from "@/components/MyForms";
import { customerById, tokenClient } from "@/lib/customer";
import { stripeOn } from "@/lib/stripe";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set your password · The Garbage Service", robots: { index: false } };

/** Where the sign-up link and the forgot-password link land: pick a password, and the account is open. */
export default async function MyStart({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await tokenClient(token);
  const c = t ? await customerById(t.client_id) : null;
  if (!t || !c) {
    return (
      <MyShell title="This link has expired" sub="Links work once and only for a while."
        foot={<Link href="/my/login" className="font-semibold text-[var(--accent-text)]">Back to sign in</Link>}>
        <Link href="/my/forgot" className="btn-primary w-full">Email me a new link</Link>
      </MyShell>
    );
  }
  const welcome = t.kind === "welcome";
  const first = c.name.trim().split(/\s+/)[0];
  const username = c.email || c.phone || "";
  return (
    <MyShell title={welcome ? `Welcome, ${first}` : "Pick a new password"} sub={welcome ? `Your account for ${c.address.split(",")[0]} is ready. Just choose a password.` : `For the account at ${c.address.split(",")[0]}.`}>
      {username && <p className="mb-4 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] px-3 py-2 text-sm">You&apos;ll sign in with <b className="break-all">{c.email && c.phone ? `${c.email} or ${c.phone}` : username}</b></p>}
      <MyStartForm token={token} username={username} welcome={welcome} card={stripeOn() && c.status !== "cancelled"} price={`$${Number(c.price).toFixed(0)}`} />
    </MyShell>
  );
}
