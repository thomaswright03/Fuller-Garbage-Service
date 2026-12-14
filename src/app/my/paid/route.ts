import { NextResponse } from "next/server";
import { handleSession, stripe, stripeOn } from "@/lib/stripe";
import { recordFailure } from "@/lib/failures";

/** Where Stripe sends the customer back after paying. Records the payment right away (the webhook does the same, once). */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("s") || "";
  let ok = false;
  if (stripeOn() && /^cs_[A-Za-z0-9_]+$/.test(id)) {
    try {
      ok = (await handleSession(await stripe(`checkout/sessions/${id}`))) != null;
    } catch (e) {
      console.error("Reading the finished checkout failed:", e);
      // The owners need to know: the customer may have been charged without it being recorded here.
      await recordFailure({ kind: "payment_hook", what: `A customer came back from paying, but the payment couldn't be recorded (checkout ${id.slice(0, 24)}…). Stripe will send it again on its own.`, error: e });
    }
  }
  return NextResponse.redirect(new URL(ok ? "/my?paid=1" : "/my?paid=0", req.url), 303);
}
