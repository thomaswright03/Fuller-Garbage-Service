import Nav from "@/components/Nav";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireUser();
  return (
    <>
      <main className="max-w-3xl mx-auto p-4 pb-28">{children}</main>
      <Nav owner={me.role === "owner"} />
    </>
  );
}
