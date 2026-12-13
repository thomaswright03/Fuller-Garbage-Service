import Nav from "@/components/Nav";
import Sidebar from "@/components/Sidebar";
import CountUp from "@/components/CountUp";
import { isOwnerView, portalSide, requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireUser();
  const portal = await portalSide();
  const ownerView = me.role === "owner" && (await isOwnerView());
  return (
    <>
      <Sidebar role={me.role} name={me.name} avatar={me.avatar ?? null} payType={me.pay_type} portal={portal} ownerView={ownerView} />
      <div className="md:pl-60">
        <main className={`${portal === "owner" ? "max-w-6xl" : "max-w-4xl"} mx-auto px-4 pt-5 md:px-8 md:pt-8 pb-28 md:pb-12`}>{children}</main>
      </div>
      <Nav role={me.role} payType={me.pay_type} portal={portal} ownerView={ownerView} />
      <CountUp />
    </>
  );
}
