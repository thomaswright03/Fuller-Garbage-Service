import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import LoginForm from "./LoginForm";
import Icon from "@/components/Icon";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  const sql = await db();
  const [{ count }] = await sql<{ count: number }[]>`select count(*)::int as count from users`;
  return (
    <main className="login-bg min-h-dvh flex items-center justify-center p-4">
      <div className="w-full max-w-[380px] page-enter">
        <div className="text-center mb-7">
          <span className="inline-grid place-items-center h-12 w-12 rounded-2xl bg-[var(--accent)] text-white shadow-[var(--shadow-md)]"><Icon name="bin" size={24} strokeWidth={2} /></span>
          <h1 className="h1 mt-4">Fuller Garbage Service</h1>
          <p className="muted mt-1">{count === 0 ? "First time here? Set up the owner account." : "Sign in to start your shift."}</p>
        </div>
        <div className="card p-6 shadow-[var(--shadow-lg)]">
          <LoginForm setup={count === 0} />
        </div>
      </div>
    </main>
  );
}
