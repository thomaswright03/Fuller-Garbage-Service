import Nav from "@/components/Nav";
import Sidebar from "@/components/Sidebar";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireUser();
  return (
    <>
      <Sidebar role={me.role} name={me.name} />
      <div className="md:pl-56">
        <main className="max-w-3xl mx-auto p-4 pb-28 md:pb-10">{children}</main>
      </div>
      <Nav role={me.role} />
    </>
  );
}
