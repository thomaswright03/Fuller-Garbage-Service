import { STOP_PHOTO_HOURS } from "@/lib/photos";
import { currentCustomer, photoKeyOk } from "@/lib/customer";
import { db } from "@/lib/db";

/** The photo the crew took at one stop. Open to the customer it belongs to, or to a signed link from their email. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id) || 0;
  const sql = await db();
  const [s] = await sql<{ client_id: number; photo: string | null }[]>`select client_id, photo from services where id = ${id} and coalesce(photo_at, created_at) > now() - make_interval(hours => ${STOP_PHOTO_HOURS})`;
  const signed = photoKeyOk(id, new URL(req.url).searchParams.get("k"));
  if (!s?.photo || (!signed && (await currentCustomer())?.id !== s.client_id)) return new Response("Not found", { status: 404 });
  const m = s.photo.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(m[2], "base64"), {
    headers: { "Content-Type": m[1], "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" },
  });
}
