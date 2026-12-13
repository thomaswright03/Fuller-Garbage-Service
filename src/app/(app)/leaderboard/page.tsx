import Link from "next/link";
import { requireKnocking } from "@/lib/auth";
import { leaderboard } from "@/lib/knocking";
import { startOfMonth, startOfWeek, todayISO } from "@/lib/util";

const RANGES = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["all", "All"]] as const;
type Range = (typeof RANGES)[number][0];

// Quiet gold / silver / bronze accents for the podium.
const MEDAL: Record<number, { ring: string; block: string; height: string }> = {
  1: { ring: "ring-amber-400", block: "bg-amber-100 text-amber-900", height: "h-36" },
  2: { ring: "ring-gray-300", block: "bg-gray-200 text-gray-800", height: "h-28" },
  3: { ring: "ring-orange-300", block: "bg-orange-100 text-orange-900", height: "h-20" },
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
            <div className="card pt-6 pb-0 overflow-hidden">
              <div className="flex items-end justify-center gap-3 sm:gap-5">
                {podium.map((p, i) => {
                  const m = MEDAL[p.place];
                  const mine = p.id === me.id;
                  return (
                    <div key={p.id} className="flex flex-col items-center w-28 sm:w-36">
                      <div className={`grid place-items-center h-12 w-12 rounded-full bg-[var(--surface-2)] ring-2 ${m.ring} text-base font-semibold`}>{initials(p.name)}</div>
                      <div className={`mt-2 text-sm text-center truncate max-w-full ${mine ? "font-semibold" : "font-medium"}`}>{p.name}{mine ? " (you)" : ""}</div>
                      <div className="text-2xl font-bold num">{p.signups}</div>
                      <div className="muted -mt-0.5 mb-2">{p.signups === 1 ? "signup" : "signups"}</div>
                      <div className={`podium-block w-full ${m.height} ${m.block} rounded-t-xl grid place-items-start justify-center pt-2 text-lg font-bold num ${mine ? "outline outline-2 outline-[var(--accent)] -outline-offset-2" : ""}`} style={{ animationDelay: `${i * 90}ms` }}>
                        {p.place}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {rest.length > 0 && (
              <div className="card py-1">
                <ol className="divide-y">
                  {rest.map((b, i) => (
                    <li key={b.id} className={`flex items-center justify-between py-2.5 ${b.id === me.id ? "font-semibold" : ""}`}>
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-6 text-right text-sm text-[var(--muted)] num">{i + 4}</span>
                        <span className="truncate">{b.name}{b.id === me.id ? " (you)" : ""}</span>
                      </span>
                      <span className="num">{b.signups} <span className="muted">{b.signups === 1 ? "signup" : "signups"}</span></span>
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
