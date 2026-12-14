"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { project, runPipe, type PipeFixed, type PipeInputs, type StageKey } from "@/lib/bottleneckModel";

type SliderDef = { k: keyof PipeInputs; label: string; min: number; max: number; step: number; fmt: (x: number) => string; source: string };
const num = (x: number) => String(x);
const pct = (x: number) => x + "%";
const usd = (x: number) => "$" + (x % 1 ? x.toFixed(2) : x);

const SLIDERS: Record<StageKey, SliderDef[]> = {
  doors: [
    { k: "knockers", label: "Door knockers", min: 0, max: 10, step: 1, fmt: num, source: "Employees" },
    { k: "doorsDay", label: "Doors per knocker a day", min: 0, max: 100, step: 1, fmt: num, source: "Pins map" },
    { k: "days", label: "Knock days a week", min: 0, max: 7, step: 0.5, fmt: num, source: "Pins map" },
  ],
  answer: [{ k: "answer", label: "Answer rate", min: 0, max: 100, step: 1, fmt: pct, source: "Pins map" }],
  close: [{ k: "close", label: "Close rate", min: 0, max: 40, step: 0.1, fmt: pct, source: "Pins map" }],
  firstPay: [{ k: "firstPay", label: "Pay their first bill", min: 0, max: 100, step: 1, fmt: pct, source: "Payments" }],
  keep: [{ k: "keep", label: "Stay each month", min: 50, max: 100, step: 0.1, fmt: pct, source: "Customers" }],
  crew: [
    { k: "active", label: "Customers now", min: 0, max: 400, step: 1, fmt: num, source: "Customers" },
    { k: "zones", label: "Zones with a can crew", min: 0, max: 20, step: 1, fmt: num, source: "Zones" },
  ],
  cash: [
    { k: "price", label: "Price a month", min: 5, max: 60, step: 1, fmt: usd, source: "Settings" },
    { k: "firstAmt", label: "Knocker pay, first month", min: 0, max: 30, step: 0.5, fmt: usd, source: "Employees" },
    { k: "monthlyAmt", label: "Knocker pay, each month after", min: 0, max: 20, step: 0.5, fmt: usd, source: "Employees" },
    { k: "runPay", label: "Crew pay per zone run", min: 0, max: 60, step: 1, fmt: usd, source: "Settings" },
  ],
};

/** A believable small business, for trying the sliders before there is real data. */
const EXAMPLE: PipeInputs = { knockers: 2, doorsDay: 30, days: 5, answer: 44, close: 8.4, firstPay: 86, keep: 93, active: 37, zones: 2, price: 30, firstAmt: 10, monthlyAmt: 5, runPay: 20 };

const BLUE = "linear-gradient(90deg,#1e3a8a 0%,#2563eb 28%,#93c5fd 47%,#3b82f6 60%,#1e40af 100%)";
const RED = "linear-gradient(90deg,#7f1d1d 0%,#dc2626 28%,#fca5a5 47%,#ef4444 60%,#991b1b 100%)";
const STEEL = "linear-gradient(90deg,#475569 0%,#94a3b8 30%,#e2e8f0 48%,#94a3b8 65%,#475569 100%)";
const PIPE_COL = "w-[clamp(72px,24%,240px)] shrink-0";
const money = (x: number) => (x < 0 ? "−$" : "$") + Math.abs(Math.round(x)).toLocaleString("en-US");
const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString("en-US");
/** Pipe width on screen for a 0..1 share: never thinner than a trickle. */
const w = (share: number) => Math.max(8, Math.round(share * 100));

/**
 * The Bottleneck pipe: customers flow down from the first knock to cash on the 10th. Every stretch is as
 * wide as the share of the flow it lets through, the narrowest is red, and each has its own sliders,
 * which start at the live numbers.
 */
export default function BottleneckPipe({ live, fixed, noData }: { live: PipeInputs; fixed: PipeFixed; noData: (keyof PipeInputs)[] }) {
  const [v, setV] = useState<PipeInputs>(live);
  const m = useMemo(() => runPipe(v, fixed), [v, fixed]);
  const in3 = useMemo(() => project(v, fixed, 3), [v, fixed]);
  const changed = (Object.keys(live) as (keyof PipeInputs)[]).some((k) => v[k] !== live[k]);
  const bn = m.bottleneck;
  const empty = live.active === 0 && live.doorsDay === 0;

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-center justify-between gap-6 rounded-2xl bg-slate-900 p-6 text-white sm:p-7">
        <div className="min-w-0 flex-[1_1_380px] space-y-2">
          <div className="flex items-center gap-2.5">
            <span className={`h-2.5 w-2.5 rounded-full ${bn ? "bn-pulse bg-red-500" : "bg-emerald-400"}`} />
            <span className={`text-xs font-bold uppercase tracking-[.12em] ${bn ? "text-red-300" : "text-emerald-300"}`}>{bn ? "The pipe pinches here" : "Nothing is pinching"}</span>
          </div>
          <div className="text-2xl font-extrabold tracking-tight sm:text-[28px]">{bn ? bn.name : "Every stretch is wide open"}</div>
          <p className="max-w-xl text-[15px] leading-relaxed text-slate-300">{bn ? bn.why : "To grow faster from here, put more knockers on the street. Then watch which stretch narrows first."}</p>
          {bn && <Link href={bn.href} className="mt-1 inline-block rounded-lg bg-white px-4 py-2.5 text-sm font-bold text-slate-900 hover:bg-slate-100">{bn.fix}</Link>}
        </div>
        <div className="flex flex-wrap gap-8">
          <div><div className="text-4xl font-extrabold tracking-tight tabular-nums">{m.growth > 0 ? "+" : ""}{n1(m.growth)}</div><div className="text-[13px] text-slate-400">customers a month,<br />after cancellations</div></div>
          <div><div className="text-4xl font-extrabold tracking-tight tabular-nums">{Math.round(in3)}</div><div className="text-[13px] text-slate-400">customers in 3 months<br />{money(in3 * v.price)} a month coming in</div></div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-[var(--muted)]">{changed ? "You've moved the sliders. This is a what-if, not today's numbers." : empty ? "No knocks or customers yet, so the pipe is empty. Try the example to see how it works." : "These are today's numbers. Drag a slider to try a what-if."}</span>
        <span className="flex gap-2">
          {changed && <button type="button" onClick={() => setV(live)} className="btn py-2">Back to live numbers</button>}
          <button type="button" onClick={() => setV(EXAMPLE)} className="btn py-2">Try an example</button>
        </span>
      </div>

      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-6 shadow-[var(--shadow-md)] sm:px-6">
        <div className="mb-1.5 flex items-center gap-4">
          <div className={`${PIPE_COL} flex justify-center`}><div className="h-4 w-1/2 rounded-t-md" style={{ background: STEEL }} /></div>
          <div className="text-[11px] font-bold uppercase tracking-[.1em] text-[var(--muted)]">Doors in</div>
        </div>
        {m.stages.map((s, i) => {
          const isBn = bn?.key === s.key;
          const next = m.stages[i + 1];
          const a = (100 - w(s.width)) / 2, b = next ? (100 - w(next.width)) / 2 : 0;
          return (
            <div key={s.key}>
              <div className="flex items-stretch gap-3 sm:gap-4">
                <div className={`${PIPE_COL} flex justify-center`}>
                  <div className="bn-seg relative min-h-[84px] overflow-hidden" style={{ width: `${w(s.width)}%`, background: isBn ? RED : BLUE, boxShadow: isBn ? "0 0 0 5px #fee2e2" : undefined }}>
                    <div className={`bn-water ${isBn ? "bn-slow" : ""}`} />
                  </div>
                </div>
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-7 gap-y-3 py-3">
                  <div className="min-w-0 flex-[1_1_200px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-[var(--muted)]">{i + 1}</span>
                      <span className="font-bold">{s.name}</span>
                      {isBn && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-red-700">Bottleneck</span>}
                    </div>
                    <div className={`text-[22px] font-extrabold tracking-tight tabular-nums ${isBn ? "text-red-700" : ""}`}>{s.headline}</div>
                    <div className="text-xs leading-snug text-[var(--muted)]">{s.fact}</div>
                    <div className="mt-1 text-xs font-semibold tabular-nums text-[var(--text-2)]">Lets {Math.round(s.width * 100)}% through</div>
                  </div>
                  <div className="min-w-0 flex-[1.4_1_260px] space-y-2">
                    {SLIDERS[s.key].map((d) => {
                      const max = Math.max(d.max, Math.ceil(live[d.k] * 1.5));
                      const missing = noData.includes(d.k);
                      return (
                        <div key={d.k} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 pb-2 pt-2.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <label htmlFor={`bn-${d.k}`} className="text-[13px] font-semibold">{d.label}</label>
                            <span className="text-[15px] font-extrabold tabular-nums">{d.fmt(v[d.k])}</span>
                          </div>
                          <input id={`bn-${d.k}`} type="range" className="bn-range" min={d.min} max={max} step={d.step} value={v[d.k]} onChange={(e) => setV({ ...v, [d.k]: Number(e.target.value) })} />
                          <div className="flex justify-between text-[11px] text-[var(--muted)]"><span>From {d.source}</span><span>{missing ? "No data yet" : v[d.k] === live[d.k] ? "Live" : `Live: ${d.fmt(live[d.k])}`}</span></div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
              {next && <div className="flex"><div className={`${PIPE_COL} h-6`}><div className="bn-seg h-full w-full" style={{ background: STEEL, clipPath: `polygon(${a}% 0, ${100 - a}% 0, ${100 - b}% 100%, ${b}% 100%)` }} /></div></div>}
            </div>
          );
        })}
        <div className="mt-1.5 flex items-center gap-4">
          <div className={`${PIPE_COL} flex justify-center`}><div className="bn-seg h-4 rounded-b-md" style={{ width: `${w(m.stages[m.stages.length - 1].width)}%`, background: STEEL }} /></div>
          <div className="text-[11px] font-bold uppercase tracking-[.1em] text-[var(--muted)]">Growth out</div>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="h2">Cash this month</h2><span className="text-[13px] text-[var(--muted)]">Customers pay on the 1st. Everyone is paid on the 10th.</span></div>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(165px,1fr))]">
          <Tile label="In on the 1st" value={money(m.moneyIn)} note={`${n1(v.active + m.newPaid)} paying × ${usd(v.price)}`} tone="green" />
          <Tile label="Can crew" value={money(m.crewCost)} note={`${v.zones} ${v.zones === 1 ? "zone" : "zones"}, 2 runs a week × ${usd(v.runPay)}`} />
          <Tile label="Door knockers" value={money(m.knockCost)} note={`${n1(m.newPaid)} new × ${usd(v.firstAmt)} + ${v.active} × ${usd(v.monthlyAmt)}`} />
          {fixed.expenses > 0 && <Tile label="Other costs" value={money(fixed.expenses)} note="Expenses entered this month" />}
          <Tile label="Left after the 10th" value={money(m.net)} note={m.net < 0 ? "Short on payday" : "Covers everyone on payday"} tone={m.net < 0 ? "red" : "dark"} />
        </div>
      </section>
    </div>
  );
}

function Tile({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "green" | "red" | "dark" }) {
  const solid = tone === "red" || tone === "dark";
  return (
    <div className={`rounded-xl p-4 ${tone === "red" ? "bg-red-700 text-white" : tone === "dark" ? "bg-slate-900 text-white" : "bg-[var(--surface-2)]"}`}>
      <div className={`text-xs font-semibold ${solid ? "text-slate-200" : "text-[var(--muted)]"}`}>{label}</div>
      <div className={`mt-1 text-2xl font-extrabold tabular-nums ${tone === "green" ? "text-[var(--accent-text)]" : ""}`}>{value}</div>
      <div className={`text-xs ${solid ? "text-slate-200" : "text-[var(--muted)]"}`}>{note}</div>
    </div>
  );
}
