import Link from "next/link";
import Icon from "@/components/Icon";
import { requireCrew } from "@/lib/auth";
import { runData } from "@/lib/crew";
import CrewMap from "@/components/CrewMap";

export const metadata = { title: "Crew map" };

export default async function CrewMapPage({ searchParams }: { searchParams: Promise<{ run?: string; u?: string }> }) {
  const me = await requireCrew();
  const sp = await searchParams;
  const forUser = me.role === "owner" && sp.u ? Number(sp.u) || null : null;
  const data = await runData(me, sp.run, forUser);
  const q = (r: string) => `?run=${r}${forUser ? `&u=${forUser}` : ""}`;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <Link href={`/crew${q(data.run)}`} className="back-link"><Icon name="arrowLeft" size={15} />Today</Link>
        <div className="flex gap-1 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-1 text-sm font-semibold">
          {(["out", "in"] as const).map((r) => (
            <Link key={r} href={q(r)} replace className={`rounded-lg px-3 py-1.5 ${data.run === r ? "bg-[var(--surface)] shadow-sm" : "text-[var(--muted)]"}`}>{r === "out" ? "To the curb" : "Back up"}</Link>
          ))}
        </div>
      </div>
      <CrewMap key={`${data.run}-${forUser ?? "all"}`} data={data} />
    </div>
  );
}
