import Link from "next/link";
import { requireKnocking } from "@/lib/auth";
import { leaderboard } from "@/lib/knocking";
import { startOfMonth, startOfWeek, todayISO } from "@/lib/util";

const RANGES = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["all", "All"]] as const;
type Range = (typeof RANGES)[number][0];

// Quiet gold / silver / bronze accents for the podium.
const MEDAL: Record<number, { tone: string; height: string }> = {
  1: { tone: "gold", height: "h-48 sm:h-52" },
  2: { tone: "silver", height: "h-40 sm:h-44" },
  3: { tone: "bronze", height: "h-32 sm:h-36" },
};

export default async function Leaderboard({ searchParams }: { searchParams: Promise<{ board?: string }> }) {
  const me = await requireKnocking();
  const sp = await searchParams;
  const today = todayISO();
  const range: Range = (RANGES.find(([v]) => v === sp.board)?.[0] as Range) || "week";
  const from = range === "day" ? today : range === "month" ? startOfMonth(today) : range === "all" ? "2000-01-01" : startOfWeek(today);
  const board = await leaderboard(from);
  const top = board.slice(0, 3);
  const rest = board.slice(3);
  const nobody = board.every((b) => b.signups === 0);
  // Podium order: 2nd, 1st, 3rd.
  const podium = [top[1] && { ...top[1], place: 2 }, top[0] && { ...top[0], place: 1 }, top[2] && { ...top[2], place: 3 }].filter(Boolean) as ((typeof board)[number] & { place: number })[];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-3 justify-between items-center">
        <h1 className="h1">Leaderboard</h1>
        <div className="seg" role="tablist" aria-label="Time period">
          {RANGES.map(([v, l]) => (
            <Link key={v} href={v === "week" ? "/leaderboard" : `/leaderboard?board=${v}`} role="tab" aria-selected={range === v} className={range === v ? "is-on" : ""} scroll={false}>{l}</Link>
          ))}
        </div>
      </div>

      <div key={range} className="board-fade space-y-5">
        {board.length === 0 || nobody ? (
          <div className="card text-center py-10">
            <div className="font-semibold">No signups {range === "day" ? "today" : range === "week" ? "this week" : range === "month" ? "this month" : "yet"}</div>
            <p className="muted mt-1">The first customer signed shows up here.</p>
          </div>
        ) : (
          <>
            <div className="card podium-stage relative px-3 sm:px-6 pt-8 pb-0 overflow-hidden">
              <div className="podium-glow" style={{ animationDelay: `${120 + (podium.length - 1) * 400}ms` }} aria-hidden />
              <div className="relative flex items-end justify-center gap-1.5 sm:gap-3">
                {podium.map((p) => {
                  const m = MEDAL[p.place];
                  const mine = p.id === me.id;
                  // Bars are already there; names land on them lowest place first, gold last.
                  const order = podium.length - [...podium].sort((a, b) => b.place - a.place).findIndex((x) => x.id === p.id);
                  const delay = { animationDelay: `${120 + (podium.length - order) * 400}ms` };
                  return (
                    <div key={p.id} className="flex flex-col items-center flex-1 max-w-[11rem] min-w-0">
                      <div className={`podium-avatar podium-reveal ${m.tone} relative z-10 -mb-7 grid place-items-center h-14 w-14 rounded-full text-base font-semibold`} style={delay}>{initials(p.name)}</div>
                      <div className={`podium-block ${m.tone} ${m.height} w-full rounded-t-2xl flex flex-col items-center pt-9 px-2 text-center min-w-0 overflow-hidden ${mine ? "is-me" : ""}`}>
                        <div className="podium-reveal w-full min-w-0" style={delay}>
                          <div className="w-full truncate text-sm font-semibold leading-tight">{p.name}</div>
                          {mine && <div className="text-[11px] font-medium opacity-70">You</div>}
                          <div className="mt-1.5 text-3xl font-bold num leading-none">{p.signups}</div>
                          <div className="text-xs opacity-70 mt-0.5">{p.signups === 1 ? "signup" : "signups"}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="podium-plinth -mx-3 sm:-mx-6 h-3" />
            </div>

            {rest.length > 0 && (
              <div className="card py-1">
                <ol className="divide-y">
                  {rest.map((b, i) => (
                    <li key={b.id} className={`flex items-center justify-between gap-3 py-2.5 px-2 -mx-1 rounded-lg ${b.id === me.id ? "bg-[var(--accent-soft)]" : ""}`}>
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-5 text-right text-sm text-[var(--muted)] num">{i + 4}</span>
                        <span className="grid place-items-center h-8 w-8 shrink-0 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-xs font-semibold text-[var(--text-2)]">{initials(b.name)}</span>
                        <span className="truncate font-medium">{b.name}</span>{b.id === me.id && <span className="pill shrink-0 bg-[var(--surface)] border border-[var(--border)] text-[11px] py-0.5">you</span>}
                      </span>
                      <span className="shrink-0"><span className="font-semibold num">{b.signups}</span> <span className="muted">{b.signups === 1 ? "signup" : "signups"}</span></span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function initials(name: string) {
  return name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
}
