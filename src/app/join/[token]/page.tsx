import { db } from "@/lib/db";
import BrandLogo from "@/components/BrandLogo";
import JoinForm from "./JoinForm";

export const metadata = { title: "Join the team" };
export const dynamic = "force-dynamic";

/** Public sign-up page for a new hire (the link the owner texted them). */
export default async function Join({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const sql = await db();
  const [inv] = await sql<{ role: string; name: string | null; phone: string | null; email: string | null; used_at: string | null; revoked_at: string | null; expired: boolean }[]>`
    select role, name, phone, email, used_at, revoked_at, expires_at < now() as expired from invites where token = ${token}`;
  const bad = !inv ? "This link doesn't work." : inv.used_at ? "This link was already used. Sign in instead." : inv.revoked_at || inv.expired ? "This link has expired. Ask for a new one." : "";
  const crew = inv?.role === "employee";
  return (
    <main className="login-bg flex min-h-dvh items-center justify-center p-4">
      <div className="page-enter w-full max-w-[440px]">
        <div className="mb-6 text-center">
          <BrandLogo size={64} className="mx-auto" />
          <h1 className="h1 mt-3">{bad ? "The Garbage Service" : `Welcome${inv?.name ? `, ${inv.name.split(" ")[0]}` : ""}!`}</h1>
          {!bad && <p className="muted mt-1">You&apos;re joining as <b className="text-[var(--text)]">{crew ? "can crew" : inv?.role === "owner" ? "an owner" : "a door knocker"}</b>. Fill this in once and you&apos;re signed up.</p>}
        </div>
        <div className="card p-6 shadow-[var(--shadow-lg)]">
          {bad ? (
            <div className="space-y-3 text-center"><p className="font-medium">{bad}</p><a className="btn-primary inline-flex" href={crew ? "/crew/login" : inv?.role === "owner" ? "/owner/login" : "/login"}>Go to sign in</a></div>
          ) : <JoinForm owner={inv!.role === "owner"} token={token} name={inv!.name || ""} phone={inv!.phone || ""} email={inv!.email || ""} />}
        </div>
      </div>
    </main>
  );
}
