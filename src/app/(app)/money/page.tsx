import Link from "next/link";
import Icon from "@/components/Icon";
import { requireKnocking } from "@/lib/auth";
import { db } from "@/lib/db";
import { royaltiesFor } from "@/lib/knocking";
import { money, prettyDate, todayISO } from "@/lib/util";
import PayoutHandleForm from "@/components/PayoutHandleForm";
import PasswordForm from "../me/PasswordForm";
import KnockStatsSection from "@/components/KnockStatsSection";
import PopSection from "@/components/PopSection";
import { addPayout, logout } from "../../actions";

type Person = { id: number; name: string; royalty_monthly: number; payout_method: string | null; payout_handle: string | null };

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
        <div className="card text-center"><div className="muted">Owed to knockers right now</div><div className="text-3xl font-bold text-green-700">{money(owed)}</div></div>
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

  const whoId = owner && u ? Number(u) : me.id;
  const [who] = await sql<Person[]>`select id, name, royalty_monthly, payout_method, payout_handle from users where id = ${whoId}`;
  const r = await royaltiesFor(who.id, who.royalty_monthly);
  const payouts = await sql<{ id: number; amount: number; paid_on: string; note: string | null }[]>`
    select id, amount, paid_on::text, note from payouts where user_id = ${who.id} and kind = 'royalty' order by paid_on desc, id desc limit 20`;
  const self = who.id === me.id;

  const royaltyCard = (
    <div className="card">
      <p className="muted">{money(who.royalty_monthly)} a month for every active customer {self ? "you" : "they"} signed.</p>
      <div className="grid grid-cols-3 text-center mt-3">
        <div><div className="text-2xl font-bold">{r.active}</div><div className="muted">active customers</div></div>
        <div><div className="text-2xl font-bold">{money(r.monthly)}</div><div className="muted">per month now</div></div>
        <div><div className="text-2xl font-bold text-green-700">{money(r.owed)}</div><div className="muted">owed</div></div>
      </div>
      <p className="muted text-center mt-2">{money(r.earned)} earned all time • {money(r.paid)} paid out</p>
    </div>
  );
  const customersCard = (
    <div className="card">
      <h2 className="h2">Customers {self ? "I" : "they"} signed ({r.clients.length})</h2>
      {r.clients.length === 0 && <p className="muted mt-1">None yet.</p>}
      <ul className="divide-y mt-1">
        {r.clients.map((c) => (
          <li key={c.id} className="flex justify-between py-2 gap-2">
            <div className="min-w-0">
              <div className="font-medium truncate">{c.name}</div>
              <div className="muted truncate">{c.address} • since {prettyDate(c.start_date)}{c.status === "cancelled" ? ` • cancelled ${prettyDate(c.ended_on)}` : c.status === "paused" ? " • paused" : ""}</div>
            </div>
            <div className="text-right shrink-0">
              <div className="font-semibold">{money(c.earned)}</div>
              <div className="muted">{c.months} mo</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
  const payoutsCard = (
    <div className="card">
      <h2 className="h2">Payout history</h2>
      {payouts.length === 0 ? <p className="muted mt-1">No payouts yet.</p> : (
        <ul className="divide-y mt-1">
          {payouts.map((p) => <li key={p.id} className="flex justify-between py-2"><span>{prettyDate(p.paid_on)}{p.note ? ` • ${p.note}` : ""}</span><span className="font-semibold">{money(p.amount)}</span></li>)}
        </ul>
      )}
    </div>
  );

  // A knocker's own Profile: three pop-out sections.
  if (self && !owner) {
    return (
      <div className="space-y-3">
        <div className="pb-1">
          <h1 className="h1">Profile</h1>
          <p className="muted">{me.name}</p>
        </div>
        <PopSection title="Payouts" icon="dollar" hint={`${money(r.owed)} owed • ${r.active} active customers`} open>
          {royaltyCard}
          {customersCard}
          {payoutsCard}
          <PayoutHandleForm method={who.payout_method} handle={who.payout_handle} />
        </PopSection>
        <PopSection title="Personal Stats" icon="chart" hint="Doors, signups, close rate and your last 14 days">
          <KnockStatsSection me={me} basePath="/money" />
        </PopSection>
        <PopSection title="Username and Password" icon="lock" hint={`Signed in as ${me.username}`}>
          <div className="card">
            <div className="muted">Username</div>
            <div className="font-semibold mt-0.5">{me.username}</div>
            <p className="muted mt-2">Only an owner can change your username.</p>
          </div>
          <PasswordForm />
        </PopSection>
        <form action={logout} className="pt-2"><button className="btn-secondary w-full">Log out</button></form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {owner && <Link href="/money" className="back-link"><Icon name="arrowLeft" size={15} />Royalties</Link>}
      <h1 className="h1">{self ? "My money" : who.name}</h1>
      {royaltyCard}
      {customersCard}
      {payoutsCard}
      {self ? (
        <>
          <PayoutHandleForm method={who.payout_method} handle={who.payout_handle} />
          <PasswordForm />
          <form action={logout}><button className="btn-secondary w-full">Log out</button></form>
        </>
      ) : (
        <p className="muted">Pay them on: {who.payout_method ? `${who.payout_method} ${who.payout_handle || ""}` : "not set yet"}</p>
      )}
    </div>
  );
}
