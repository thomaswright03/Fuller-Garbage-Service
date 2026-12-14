import Link from "next/link";
import Icon from "@/components/Icon";
import { requireKnocking } from "@/lib/auth";
import { db } from "@/lib/db";
import { royaltiesFor } from "@/lib/knocking";
import { PAYOUT_DAY, money, nextPayoutDate, prettyDate, todayISO } from "@/lib/util";
import { addPayout } from "../../actions";
import { redirect } from "next/navigation";
import RoyaltyDetail from "@/components/RoyaltyDetail";

type Person = { id: number; name: string; royalty_monthly: number; payout_method: string | null; payout_handle: string | null };

export const metadata = { title: "Money" };

export default async function Money({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const me = await requireKnocking();
  const owner = me.role === "owner";
  const { u } = await searchParams;
  const sql = await db();

  // Owner overview: everyone who earns royalties or has signed someone up.
  if (owner && !u) {
    const people = await sql<Person[]>`
      select id, name, royalty_monthly, payout_method, payout_handle from users
      where active and (royalty_monthly > 0 or role = 'knocker' or exists (select 1 from clients c where c.signed_by = users.id))
      order by name`;
    const all = await Promise.all(people.map(async (p) => ({ p, r: await royaltiesFor(p.id, p.royalty_monthly) })));
    const owed = all.reduce((a, x) => a + x.r.owed, 0);
    return (
      <div className="space-y-4">
        <h1 className="h1">Royalties</h1>
        <p className="muted">Each knocker earns their monthly royalty for every customer they signed, for every month that customer is active. Set someone&apos;s royalty on their Team page.</p>
        <div className="card text-center"><div className="muted">Owed to knockers right now</div><div className="text-3xl font-bold text-green-700">{money(owed)}</div><div className="muted mt-1">Next payout: {prettyDate(nextPayoutDate())} • knockers are paid on the {PAYOUT_DAY}th of every month</div></div>
        {all.map(({ p, r }) => (
          <div key={p.id} className="card space-y-2">
            <div className="flex justify-between items-baseline">
              <Link href={`/money?u=${p.id}`} className="h2 text-green-800">{p.name} →</Link>
              <span className="muted">{money(p.royalty_monthly)}/customer/mo</span>
            </div>
            <div className="grid grid-cols-4 text-center text-sm">
              <div><div className="font-bold">{r.active}</div><div className="muted">active</div></div>
              <div><div className="font-bold">{money(r.earned)}</div><div className="muted">earned</div></div>
              <div><div className="font-bold">{money(r.paid)}</div><div className="muted">paid</div></div>
              <div><div className="font-bold text-green-700">{money(r.owed)}</div><div className="muted">owed</div></div>
            </div>
            <p className="muted">Pay them on: {p.payout_method ? `${p.payout_method} ${p.payout_handle || ""}` : "not set yet"}</p>
            <form action={addPayout} className="flex gap-2">
              <input type="hidden" name="user_id" value={p.id} />
              <input type="hidden" name="kind" value="royalty" />
              <input type="hidden" name="paid_on" value={todayISO()} />
              <input name="amount" inputMode="decimal" className="input py-2" placeholder="Amount $" defaultValue={r.owed > 0 ? r.owed.toFixed(2) : ""} />
              <button className="btn-primary py-2 shrink-0">I paid them</button>
            </form>
          </div>
        ))}
        {all.length === 0 && <p className="muted">No knockers yet. Add one on the Team page with Access set to Door knocker.</p>}
      </div>
    );
  }

  // A knocker's own royalties live on Profile → Payouts.
  if (!owner || !u || Number(u) === me.id) redirect("/profile/payouts");
  const [who] = await sql<{ name: string }[]>`select name from users where id = ${Number(u)}`;
  return (
    <div className="space-y-4">
      <Link href="/money" className="back-link"><Icon name="arrowLeft" size={15} />Royalties</Link>
      <h1 className="h1">{who?.name || "Unknown"}</h1>
      <RoyaltyDetail userId={Number(u)} self={false} />
    </div>
  );
}
