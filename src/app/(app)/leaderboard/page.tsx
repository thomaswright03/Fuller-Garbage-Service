import Link from "next/link";
import { requireKnocking } from "@/lib/auth";
import { leaderboard } from "@/lib/knocking";
import { startOfMonth, startOfWeek, todayISO } from "@/lib/util";

export default async function Leaderboard({ searchParams }: { searchParams: Promise<{ board?: string }> }) {
  const me = await requireKnocking();
  const sp = await searchParams;
  const today = todayISO();
  const range = sp.board === "month" || sp.board === "all" ? sp.board : "week";
  const board = await leaderboard(range === "month" ? startOfMonth(today) : range === "all" ? "2000-01-01" : startOfWeek(today));

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h1 className="h1">Leaderboard</h1>
        <div className="flex gap-1 text-sm">
          {[["week", "Week"], ["month", "Month"], ["all", "All"]].map(([v, l]) => (
            <Link key={v} href={v === "week" ? "/leaderboard" : `/leaderboard?board=${v}`} className={`pill px-2.5 py-1 ${range === v ? "bg-green-700 text-white" : "bg-white border"}`}>{l}</Link>
          ))}
        </div>
      </div>
      <div className="card">
        <ol className="divide-y">
          {board.map((b, i) => (
            <li key={b.id} className={`flex justify-between py-2.5 ${b.id === me.id ? "font-semibold" : ""}`}>
              <span><span className={`inline-grid place-items-center h-6 w-6 mr-2 rounded-full text-xs font-semibold num ${i === 0 ? "bg-amber-100 text-amber-800" : i === 1 ? "bg-gray-200 text-gray-700" : i === 2 ? "bg-orange-100 text-orange-800" : "text-gray-500"}`}>{i + 1}</span>{b.name}{b.id === me.id ? " (you)" : ""}</span>
              <span><span className="text-green-700">{b.signups} signups</span> <span className="muted">• {b.doors} doors</span></span>
            </li>
          ))}
          {board.length === 0 && <li className="muted py-2">No knocks yet.</li>}
        </ol>
      </div>
    </div>
  );
}
