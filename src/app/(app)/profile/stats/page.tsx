import ProfileHeader from "@/components/ProfileHeader";
import { isCrewSide, isOwnerView, requireUser } from "@/lib/auth";
import KnockStatsSection from "@/components/KnockStatsSection";
import CrewStatsSection from "@/components/CrewStatsSection";

export const metadata = { title: "My stats" };

export default async function PersonalStats({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const me = await requireUser();
  const crewSide = me.role === "employee" || (await isCrewSide());
  const ownerView = await isOwnerView();
  const { u } = await searchParams;
  void ownerView;
  if (crewSide) {
    return (
      <div className="space-y-4 max-w-3xl">
        <ProfileHeader crew={crewSide} me={me} icon="chart" title="Personal Stats" sub="Stops done, cans moved and your streak." />
        <CrewStatsSection userId={me.id} />
      </div>
    );
  }
  return (
    <div className="space-y-4 max-w-3xl">
      <ProfileHeader crew={crewSide} me={me} icon="chart" title="Personal Stats" sub="Doors, signups and how close you are to today's goal." />
      <KnockStatsSection me={me} u={u} basePath="/profile/stats" />
    </div>
  );
}
