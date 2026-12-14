import { NextResponse } from "next/server";
import { handleSession, stripe, stripeOn } from "@/lib/stripe";

/** Where Stripe sends the customer back after paying. Records the payment right away (the webhook does the same, once). */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("s") || "";
  let ok = false;
  if (stripeOn() && /^cs_[A-Za-z0-9_]+$/.test(id)) {
    try {
      ok = (await handleSession(await stripe(`checkout/sessions/${id}`))) != null;
    } catch (e) {
      console.error("Reading the finished checkout failed:", e);
    }
  }
  return NextResponse.redirect(new URL(ok ? "/my?paid=1" : "/my?paid=0", req.url), 303);
}
