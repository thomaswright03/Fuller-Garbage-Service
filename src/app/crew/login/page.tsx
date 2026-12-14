import { redirect } from "next/navigation";
import Link from "next/link";
import { currentUser } from "@/lib/auth";
import CrewLoginForm from "./CrewLoginForm";
import BrandLogo from "@/components/BrandLogo";

export const metadata = { title: "Can crew sign in" };
export const dynamic = "force-dynamic";

/** The can crew's own front door. Door knockers and owners use /login. */
export default async function CrewLoginPage() {
  if (await currentUser()) redirect("/crew");
  return (
    <main className="login-bg min-h-dvh flex items-center justify-center p-4">
      <div className="w-full max-w-[380px] page-enter">
        <div className="text-center mb-7">
          <BrandLogo size={72} className="mx-auto drop-shadow-[0_10px_18px_rgba(21,128,61,.3)]" />
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">Can crew</div>
          <h1 className="h1 mt-2">Can crew sign in</h1>
          <p className="muted mt-1">The Garbage Service · cans out, cans back.</p>
        </div>
        <div className="card p-6 shadow-[var(--shadow-lg)]">
          <CrewLoginForm />
        </div>
        <p className="mt-5 text-center text-sm text-[var(--muted)]">Door knocker? <Link href="/login" className="font-semibold text-[var(--accent-text)]">Sign in here</Link></p>
      </div>
    </main>
  );
}
