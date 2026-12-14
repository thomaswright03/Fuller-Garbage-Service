import { handleEvent, verifyWebhook } from "@/lib/stripe";

/** Stripe calls this when a checkout finishes, autopay charges on the 1st, a card fails, or a charge is refunded. */
export async function POST(req: Request) {
  const body = await req.text();
  const event = verifyWebhook(body, req.headers.get("stripe-signature"));
  if (!event) return new Response("Bad signature", { status: 400 });
  try {
    await handleEvent(event);
  } catch (e) {
    console.error("Stripe webhook failed:", event.type, e);
    return new Response("Try again", { status: 500 });
  }
  return Response.json({ received: true });
}
