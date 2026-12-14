import { redirect } from "next/navigation";
import BrandLogo from "@/components/BrandLogo";
import { adminCount, currentAdmin } from "@/lib/admin";
import { pinOn } from "@/lib/pin";
import AdminLoginForm from "./AdminLoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin sign in" };

/** The status page's own front door. Not a staff or customer sign-in: its own account, plus the owner PIN. */
export default async function AdminLoginPage() {
  if (await currentAdmin()) redirect("/admin");
  const first = (await adminCount()) === 0;
  return (
    <main className="login-bg min-h-dvh flex items-center justify-center p-4">
      <div className="w-full max-w-[380px] page-enter">
        <div className="text-center mb-7">
          <BrandLogo size={72} className="mx-auto" />
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">Admin</div>
          <h1 className="h1 mt-2">{first ? "Set up the status page" : "Status page sign in"}</h1>
          <p className="muted mt-1">{first ? "Make the one admin account. You need the owner PIN to do it." : "The Garbage Service · is everything working?"}</p>
        </div>
        <div className="card p-6 shadow-[var(--shadow-lg)]">
          {pinOn() ? <AdminLoginForm first={first} /> : <p className="text-sm">This page needs the owner PIN, and no PIN is set yet. Add a 4-digit PIN in Vercel (setting name PIN), redeploy, and come back.</p>}
        </div>
      </div>
    </main>
  );
}
