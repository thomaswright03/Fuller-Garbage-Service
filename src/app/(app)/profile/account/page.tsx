import Icon from "@/components/Icon";
import { isCrewSide, requireUser } from "@/lib/auth";
import PasswordForm from "@/components/PasswordForm";
import AvatarForm from "@/components/AvatarForm";
import NicknameForm from "@/components/NicknameForm";
import ProfileHeader, { CardTitle } from "@/components/ProfileHeader";

export const metadata = { title: "Account" };

export default async function Account() {
  const me = await requireUser();
  const crewSide = me.role === "employee" || (await isCrewSide());
  return (
    <div className="space-y-4 max-w-2xl stagger">
      <ProfileHeader crew={crewSide} me={me} icon="settings" title="Username and Password" sub={me.role === "employee" ? "Your sign-in and picture." : "Your sign-in, picture and leaderboard name."} />
      <AvatarForm name={me.name} current={me.avatar ?? null} />
      {/* Nicknames are for the door knocking leaderboard; the can crew portal has none. */}
      {me.role !== "employee" && <NicknameForm nickname={me.nickname ?? null} useNickname={!!me.use_nickname} />}
      <div className="card space-y-3">
        <CardTitle icon="users">Username</CardTitle>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-3 py-2.5">
          <span className="font-mono text-sm font-semibold">{me.username}</span>
          <span className="flex items-center gap-1 text-xs text-[var(--muted)]"><Icon name="lock" size={13} />Read only</span>
        </div>
        <p className="text-sm text-[var(--muted)]">{me.role === "owner" ? "Usernames are changed on the Team page." : "Only an owner can change your username."}</p>
      </div>
      <PasswordForm />
    </div>
  );
}
