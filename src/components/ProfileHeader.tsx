import Link from "next/link";
import Icon from "./Icon";
import Avatar from "./Avatar";

const ROLE: Record<string, string> = { owner: "Owner", knocker: "Door knocker", employee: "Can crew" };

type Me = { name: string; role: string; avatar?: string | null; nickname?: string | null; use_nickname?: boolean; created_at?: Date | string | null };

/** Shared top of the Profile pages: who you are, then this page's title. */
export default function ProfileHeader({ me, icon, title, sub, crew }: { me: Me; icon: string; title: string; sub?: React.ReactNode; crew?: boolean }) {
  const since = me.created_at ? new Date(me.created_at).toLocaleDateString("en-US", { month: "short", year: "numeric" }) : null;
  return (
    <header className="space-y-4">
      <div className="md:hidden"><Link href={crew ?? me.role === "employee" ? "/crew/profile" : "/profile"} className="back-link"><Icon name="arrowLeft" size={15} />Profile</Link></div>
      <div className="flex items-center gap-3">
        <Avatar name={me.name} src={me.avatar} className="h-12 w-12 text-base font-semibold bg-[var(--accent-soft)] text-[var(--accent-text)] ring-2 ring-[var(--surface)] shadow-sm" />
        <div className="min-w-0">
          <div className="font-semibold truncate">{me.name}{me.use_nickname && me.nickname ? <span className="text-[var(--muted)] font-normal"> · “{me.nickname}”</span> : null}</div>
          <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
            <span className="pill bg-[var(--accent-soft)] text-[var(--accent-text)] text-[11px] py-0.5">{ROLE[me.role] || me.role}</span>
            {since && <span>Member since {since}</span>}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2.5 pt-1">
        <span className="grid place-items-center h-9 w-9 shrink-0 rounded-xl bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-2)]"><Icon name={icon} size={18} /></span>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight leading-tight">{title}</h1>
          {sub && <p className="text-sm text-[var(--muted)]">{sub}</p>}
        </div>
      </div>
    </header>
  );
}

/** A card heading with a small icon. */
export function CardTitle({ icon, children, right }: { icon: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold"><Icon name={icon} size={17} className="text-[var(--muted)]" />{children}</h2>
      {right}
    </div>
  );
}
