import Icon from "@/components/Icon";
import Link from "next/link";
import { requireKnocking } from "@/lib/auth";
import KnockStatsSection from "@/components/KnockStatsSection";

export default async function PersonalStats({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const me = await requireKnocking();
  const { u } = await searchParams;
  return (
    <div className="space-y-4">
      <div className="md:hidden"><Link href="/profile" className="back-link"><Icon name="arrowLeft" size={15} />Profile</Link></div>
      <h1 className="h1">Personal Stats</h1>
      <KnockStatsSection me={me} u={u} basePath="/profile/stats" />
    </div>
  );
}
