import Icon from "@/components/Icon";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import PasswordForm from "@/components/PasswordForm";
import AvatarForm from "@/components/AvatarForm";
import NicknameForm from "@/components/NicknameForm";

export default async function Account() {
  const me = await requireUser();
  return (
    <div className="space-y-4">
      <div className="md:hidden"><Link href="/profile" className="back-link"><Icon name="arrowLeft" size={15} />Profile</Link></div>
      <h1 className="h1">Username and Password</h1>
      <div className="card">
        <div className="muted">Username</div>
        <div className="font-semibold mt-0.5">{me.username}</div>
        <p className="muted mt-2">{me.role === "owner" ? "Usernames are changed on the Team page." : "Only an owner can change your username."}</p>
      </div>
      <PasswordForm />
      <NicknameForm nickname={me.nickname ?? null} useNickname={!!me.use_nickname} />
      <AvatarForm name={me.name} current={me.avatar ?? null} />
    </div>
  );
}
