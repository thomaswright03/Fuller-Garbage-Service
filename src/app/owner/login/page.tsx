import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import OwnerLoginForm from "./OwnerLoginForm";
import BrandLogo from "@/components/BrandLogo";

export const metadata = { title: "Owner sign in" };
export const dynamic = "force-dynamic";

/** The owners' own front door, on the owner portal. Door knockers use /login, the can crew /crew/login. */
export default async function OwnerLoginPage() {
  if (await currentUser()) redirect("/owner");
  return (
    <main className="login-bg min-h-dvh flex items-center justify-center p-4">
      <div className="w-full max-w-[380px] page-enter">
        <div className="text-center mb-7">
          <BrandLogo size={72} className="mx-auto drop-shadow-[0_10px_18px_rgba(21,128,61,.3)]" />
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">Owners</div>
          <h1 className="h1 mt-2">Owner sign in</h1>
          <p className="muted mt-1">The Garbage Service · run the business.</p>
        </div>
        <div className="card p-6 shadow-[var(--shadow-lg)]">
          <OwnerLoginForm />
        </div>
      </div>
    </main>
  );
}
