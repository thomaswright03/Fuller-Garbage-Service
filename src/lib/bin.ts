import "server-only";
import { db } from "./db";

/** What can be deleted into the bin and put back. Anything else is not accepted. */
export const BIN_KINDS = { payments: "Customer payment", payouts: "Payout", expenses: "Cost" } as const;
export type BinKind = keyof typeof BIN_KINDS;
export type BinItem = { id: number; kind: BinKind; label: string; deleted_by: string | null; deleted_at: Date };

/**
 * Deleting a payment, payout or cost keeps a full copy in deleted_items first, so it can be put back
 * exactly as it was. It only goes for good when an owner erases it (owner PIN).
 */
export async function binRow(kind: BinKind, id: number, label: string, by: string): Promise<boolean> {
  if (!(kind in BIN_KINDS) || !id) return false;
  const sql = await db();
  return sql.begin(async (tx) => {
    const kept = await tx`insert into deleted_items (kind, label, data, deleted_by) select ${kind}, ${label}, to_jsonb(t), ${by} from ${tx(kind)} t where t.id = ${id} returning id`;
    if (!kept.length) return false;
    await tx`delete from ${tx(kind)} where id = ${id}`;
    return true;
  });
}

export async function binItems(): Promise<BinItem[]> {
  const sql = await db();
  return sql<BinItem[]>`select id, kind, label, deleted_by, deleted_at from deleted_items order by deleted_at desc limit 200`;
}

/** Puts a deleted row back as it was. Fails (and keeps it in the bin) if what it belonged to is gone. */
export async function restoreBinItem(id: number): Promise<{ ok?: true; error?: string }> {
  const sql = await db();
  const [it] = await sql<{ kind: BinKind }[]>`select kind from deleted_items where id = ${id}`;
  if (!it || !(it.kind in BIN_KINDS)) return { error: "That isn't in the deleted list any more." };
  try {
    await sql.begin(async (tx) => {
      await tx`insert into ${tx(it.kind)} select r.* from deleted_items d, jsonb_populate_record(null::${tx(it.kind)}, d.data) r where d.id = ${id}`;
      await tx`delete from deleted_items where id = ${id}`;
    });
    return { ok: true };
  } catch (e) {
    console.error("restoreBinItem failed:", e);
    return { error: "That couldn't be put back. The customer or person it belonged to may have been erased." };
  }
}

export async function eraseBinItem(id: number): Promise<void> {
  const sql = await db();
  await sql`delete from deleted_items where id = ${id}`;
}
