import { handleEvent, verifyWebhook } from "@/lib/stripe";
import { noteHookOk, recordFailure } from "@/lib/failures";

/** Stripe calls this when a checkout finishes, autopay charges, a card fails, or a charge is refunded. */
export async function POST(req: Request) {
  const body = await req.text();
  const event = verifyWebhook(body, req.headers.get("stripe-signature"));
  if (!event) return new Response("Bad signature", { status: 400 });
  try {
    await handleEvent(event);
  } catch (e) {
    console.error("Stripe webhook failed:", event.type, e);
    // Owners see this in Settings and get an email. Stripe will send the message again on its own.
    const o = event?.data?.object ?? {};
    const clientId = Number(o?.metadata?.client_id) || null;
    await recordFailure({ kind: "payment_hook", clientId, what: `Stripe told us about "${event.type}" and we couldn't handle it. Stripe will try again; check this customer's payment and autopay.`, error: e });
    return new Response("Try again", { status: 500 });
  }
  await noteHookOk();
  return Response.json({ received: true });
}
