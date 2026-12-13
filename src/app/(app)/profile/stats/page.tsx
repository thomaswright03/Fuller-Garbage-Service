import ProfileHeader from "@/components/ProfileHeader";
import { requireKnocking } from "@/lib/auth";
import KnockStatsSection from "@/components/KnockStatsSection";

export default async function PersonalStats({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const me = await requireKnocking();
  const { u } = await searchParams;
  return (
    <div className="space-y-4 max-w-3xl">
      <ProfileHeader me={me} icon="chart" title="Personal Stats" sub="Doors, signups and how close you are to today's goal." />
      <KnockStatsSection me={me} u={u} basePath="/profile/stats" />
    </div>
  );
}
