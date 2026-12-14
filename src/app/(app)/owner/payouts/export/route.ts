import { requireOwner } from "@/lib/auth";
import { ownerSettings } from "@/lib/owner";
import { latestPay, periodPay } from "@/lib/payouts";
import { todayISO } from "@/lib/util";

export const dynamic = "force-dynamic";

const cell = (v: string | number | null | undefined) => {
  let s = v == null ? "" : String(v);
  // Keep a spreadsheet from treating a name or handle as a formula.
  if (/^[=+\-@\t\r]/.test(s) && typeof v !== "number") s = "'" + s;
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

/** One pay period as a CSV file (opens in Excel, Numbers and Google Sheets). Owners only. */
export async function GET(req: Request) {
  await requireOwner();
  const st = await ownerSettings();
  const p = new URL(req.url).searchParams.get("p") || "";
  const pay = /^\d{4}-\d{2}$/.test(p) ? p : latestPay(todayISO(), st.payout_day || 10);
  const r = await periodPay(pay);
  const rows: (string | number | null | undefined)[][] = [["Period start", "Period end", "Payday", "Name", "Job", "Pay plan", "Earned", "Paid", "Still owed", "Last paid on", "Pay method", "Pay handle"]];
  for (const c of r.crew) rows.push([r.per.from, r.per.to, r.per.payDate, c.u.name, "Can crew", c.rate, c.earned.toFixed(2), c.paid.toFixed(2), r.owedOf(c).toFixed(2), c.paidOn, c.u.payout_method, c.u.payout_handle]);
  for (const c of r.kn) rows.push([r.per.from, r.per.to, r.per.payDate, c.k.name, "Door knocker", c.plan.label, c.earned.toFixed(2), c.paid.toFixed(2), r.owedOf(c).toFixed(2), c.paidOn, c.k.payout_method, c.k.payout_handle]);
  const csv = "﻿" + rows.map((x) => x.map(cell).join(",")).join("\r\n") + "\r\n";
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="payouts-${r.per.from}-to-${r.per.to}.csv"`, "cache-control": "no-store" } });
}
