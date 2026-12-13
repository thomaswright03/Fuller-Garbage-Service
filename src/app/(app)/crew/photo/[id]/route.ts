import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";

/** The "where the cans are" photo for one customer, for the can crew (and owners). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me || (me.role !== "employee" && me.role !== "owner")) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const sql = await db();
  const [c] = await sql<{ cans_photo: string | null }[]>`select cans_photo from clients where id=${Number(id) || 0}`;
  const m = c?.cans_photo?.match(/^data:(image\/(?:jpeg|png|webp|svg\+xml));base64,(.+)$/);
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(m[2], "base64"), {
    headers: { "Content-Type": m[1], "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" },
  });
}
