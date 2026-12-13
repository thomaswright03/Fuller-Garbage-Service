import ProfileHeader from "@/components/ProfileHeader";
import { requireUser } from "@/lib/auth";
import KnockStatsSection from "@/components/KnockStatsSection";
import CrewStatsSection from "@/components/CrewStatsSection";

export default async function PersonalStats({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const me = await requireUser();
  const { u } = await searchParams;
  if (me.role === "employee") {
    return (
      <div className="space-y-4 max-w-3xl">
        <ProfileHeader me={me} icon="chart" title="Personal Stats" sub="Stops done, cans moved and your streak." />
        <CrewStatsSection userId={me.id} />
      </div>
    );
  }
  return (
    <div className="space-y-4 max-w-3xl">
      <ProfileHeader me={me} icon="chart" title="Personal Stats" sub="Doors, signups and how close you are to today's goal." />
      <KnockStatsSection me={me} u={u} basePath="/profile/stats" />
    </div>
  );
}
