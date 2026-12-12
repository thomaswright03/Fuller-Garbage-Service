import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  const sql = await db();
  const [{ count }] = await sql<{ count: number }[]>`select count(*)::int as count from users`;
  return (
    <main className="min-h-dvh flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <div className="text-5xl">🗑️</div>
          <h1 className="h1 mt-2">Fuller Garbage Service</h1>
          <p className="muted">{count === 0 ? "First time here? Set up the owner account." : "Log in to start your shift."}</p>
        </div>
        <LoginForm setup={count === 0} />
      </div>
    </main>
  );
}
