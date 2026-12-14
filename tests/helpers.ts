import { vi } from "vitest";
import { db } from "@/lib/db";

/** Empties every table the tests write to. */
export async function wipe() {
  const sql = await db();
  const tables = await sql<{ t: string }[]>`select quote_ident(tablename) as t from pg_tables where schemaname = 'public'`;
  await sql.unsafe(`truncate ${tables.map((x) => x.t).join(", ")} restart identity`);
}

export async function addCustomer(over: Record<string, unknown> = {}): Promise<number> {
  const sql = await db();
  const row = { name: "Pat Example", address: `${Math.floor(Math.random() * 1e6)} E Test St`, phone: "6025550100", email: "pat@example.com", monthly_price: 30, status: "active", ...over };
  const [c] = await sql<{ id: number }[]>`insert into clients ${sql(row)} returning id`;
  return c.id;
}

export async function addUser(role: "owner" | "knocker" | "employee", username: string, over: Record<string, unknown> = {}): Promise<number> {
  const sql = await db();
  const row = { name: username, first_name: username, username, password_hash: "x", role, pay_type: role === "employee" ? "per_zone" : "none", ...over };
  const [u] = await sql<{ id: number }[]>`insert into users ${sql(row)} returning id`;
  return u.id;
}

type Reply = { status?: number; json?: unknown; text?: string };
/** Replaces fetch for a test. Every outside call is recorded and answered by `answer`; nothing leaves the machine. */
export function fakeFetch(answer: (url: string, init?: RequestInit) => Reply | Promise<Reply>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const r = await answer(url, init);
    return new Response(r.text ?? JSON.stringify(r.json ?? {}), { status: r.status ?? 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", f);
  return calls;
}
