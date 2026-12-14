import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import Link from "next/link";
import LoginForm from "./LoginForm";
import BrandLogo from "@/components/BrandLogo";

export const metadata = { title: "Door knocker sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  const sql = await db();
  const [{ count }] = await sql<{ count: number }[]>`select count(*)::int as count from users`;
  return (
    <main className="login-bg min-h-dvh flex items-center justify-center p-4">
      <div className="w-full max-w-[380px] page-enter">
        <div className="text-center mb-7">
          <BrandLogo size={72} className="mx-auto drop-shadow-[0_10px_18px_rgba(21,128,61,.3)]" />
          <h1 className="h1 mt-4">The Garbage Service</h1>
          <p className="muted mt-1">{count === 0 ? "First time here? Set up the owner account." : "Sign in to start your shift."}</p>
        </div>
        <div className="card p-6 shadow-[var(--shadow-lg)]">
          <LoginForm setup={count === 0} />
        </div>
        {count > 0 && <p className="mt-5 text-center text-sm text-[var(--muted)]">Can crew? <Link href="/crew/login" className="font-semibold text-[var(--accent-text)]">Sign in here</Link></p>}
      </div>
    </main>
  );
}
