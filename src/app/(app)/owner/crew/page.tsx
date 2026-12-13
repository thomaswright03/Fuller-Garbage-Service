import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { addDays, prettyDate, startOfWeek, todayISO } from "@/lib/util";
import { setHolidayShift } from "@/app/actions";
import Icon from "@/components/Icon";
import Dispatch from "../../crew/dispatch/page";

export const dynamic = "force-dynamic";

/** Can crew operations: holiday shift switch on top, then the live dispatch board. */
export default async function OwnerCrew() {
  await requireOwner();
  const sql = await db();
  const thisWeek = startOfWeek(todayISO());
  const weeks = [thisWeek, addDays(thisWeek, 7), addDays(thisWeek, 14)];
  const on = new Set((await sql<{ w: string }[]>`select to_char(week_start,'YYYY-MM-DD') as w from holiday_shifts where week_start = any(${weeks})`).map((r) => r.w));
  return (
    <div className="space-y-5">
      <section className="card space-y-3 max-w-3xl">
        <div>
          <h2 className="h2 flex items-center gap-2"><Icon name="calendar" size={18} className="text-[var(--muted)]" />Holiday shift</h2>
          <p className="text-sm text-[var(--muted)]">When the city runs a day late (Thanksgiving, Christmas…), flip the week on. Every pickup that week moves one day later, and the crew&apos;s curb and back-up runs follow.</p>
        </div>
        <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
          {weeks.map((w, i) => (
            <li key={w} className="flex items-center gap-3 px-3 py-2.5">
              <div className="flex-1 min-w-0">
                <div className="font-medium">{i === 0 ? "This week" : i === 1 ? "Next week" : "In 2 weeks"} <span className="text-[var(--muted)] font-normal">· {prettyDate(w)} – {prettyDate(addDays(w, 6))}</span></div>
                <div className={`text-xs ${on.has(w) ? "text-amber-700 font-semibold" : "text-[var(--muted)]"}`}>{on.has(w) ? "Pickup is a day late" : "Normal schedule"}</div>
              </div>
              <form action={setHolidayShift}>
                <input type="hidden" name="week_start" value={w} />
                <input type="hidden" name="on" value={on.has(w) ? "0" : "1"} />
                <button role="switch" aria-checked={on.has(w)} aria-label={`Holiday shift ${prettyDate(w)}`} className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${on.has(w) ? "bg-amber-500" : "bg-[var(--border-strong)]"}`}>
                  <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on.has(w) ? "translate-x-6" : "translate-x-1"}`} />
                </button>
              </form>
            </li>
          ))}
        </ul>
      </section>
      <Dispatch />
    </div>
  );
}
