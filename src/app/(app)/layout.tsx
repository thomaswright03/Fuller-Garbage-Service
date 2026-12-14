import UndoToasts from "@/components/UndoToasts";
import { bottlenecks } from "@/lib/bottleneck";
import Nav from "@/components/Nav";
import Sidebar from "@/components/Sidebar";
import CountUp from "@/components/CountUp";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { purgeOldPhotosSometimes } from "@/lib/photos";
import { isOwnerView, portalSide, requireUser } from "@/lib/auth";
import { stragglerCount } from "@/lib/zones";
import { statusAlerts } from "@/lib/crewStatus";
import { openFailureCount } from "@/lib/failures";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireUser();
  after(() => purgeOldPhotosSometimes());
  const portal = await portalSide();
  const ownerView = me.role === "owner" && (await isOwnerView());
  // Owners use the owner portal; the knocker and crew portals are only for "Work as me".
  if (me.role === "owner" && portal !== "owner" && !ownerView) redirect("/to-owner");
  // Status page warning: runs with nobody on them in the next two weeks, plus what's wrong right now.
  const stragglers = portal === "owner" ? await stragglerCount() : 0;
  const unstaffed = portal === "owner" ? (await statusAlerts(me)).total : 0;
  const failed = portal === "owner" ? await openFailureCount() : 0;
  // Bottleneck warning: how many things are holding the business back.
  const blocked = portal === "owner" ? (await bottlenecks()).length : 0;
  return (
    <>
      <Sidebar role={me.role} name={me.name} avatar={me.avatar ?? null} payType={me.pay_type} portal={portal} ownerView={ownerView} unstaffed={unstaffed} blocked={blocked} stragglers={stragglers} failed={failed} />
      <div className="md:pl-60">
        <main className={`${portal === "owner" ? "max-w-6xl" : "max-w-4xl"} mx-auto px-4 pt-5 md:px-8 md:pt-8 pb-28 md:pb-12`}>{children}</main>
      </div>
      <Nav role={me.role} payType={me.pay_type} portal={portal} ownerView={ownerView} unstaffed={unstaffed} stragglers={stragglers} />
      <CountUp />
      {portal === "owner" && <UndoToasts />}
    </>
  );
}
