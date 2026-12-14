import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ownerControlsOpen } from "@/lib/pin";
import { todayISO } from "@/lib/util";

export const dynamic = "force-dynamic";

/** Left out: photos and pictures (too big), short-lived sign-in links, and sign-in passwords (even scrambled, they don't belong in a file on a phone; after a restore people set a new password). */
const SKIP_COLUMNS = new Set(["photo", "cans_photo", "avatar", "password_hash", "token_hash"]);
const SKIP_TABLES = new Set(["customer_tokens"]);

/**
 * "Download a backup" in owner Settings: every table as one JSON file, without photos.
 * Only for an owner who has entered the owner PIN. It reads; it changes nothing but the "last backup" note.
 */
export async function GET() {
  const me = await currentUser();
  if (!me || me.role !== "owner" || !(await ownerControlsOpen(me.id))) return NextResponse.json({ error: "Enter the owner PIN in Settings first." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  const sql = await db();
  const cols = await sql<{ t: string; c: string }[]>`select table_name as t, column_name as c from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`;
  const tables: Record<string, unknown[]> = {};
  for (const t of [...new Set(cols.map((x) => x.t))]) {
    if (SKIP_TABLES.has(t)) continue;
    const keep = cols.filter((x) => x.t === t && !SKIP_COLUMNS.has(x.c)).map((x) => x.c);
    tables[t] = [...(await sql`select ${sql(keep)} from ${sql(t)}`)];
  }
  const at = new Date().toISOString();
  await sql`insert into settings (key, value) values ('last_backup', ${JSON.stringify({ at, by: me.name })}) on conflict (key) do update set value = excluded.value`;
  const body = JSON.stringify({ app: "The Garbage Service", made_at: at, made_by: me.name, note: "Every table, without photos and without sign-in passwords. It holds customer contact details: keep this file private.", tables });
  return new NextResponse(body, { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="garbage-service-backup-${todayISO()}.json"`, "Cache-Control": "no-store" } });
}
