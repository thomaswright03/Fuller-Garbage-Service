import { NextResponse, type NextRequest } from "next/server";
import { ownerFromOtherSides, startSession } from "@/lib/auth";

/** An owner on the knocker or crew portal (not working "as me") is moved into the owner portal, no second password. */
export async function GET(req: NextRequest) {
  const me = await ownerFromOtherSides();
  if (!me) return NextResponse.redirect(new URL("/owner/login", req.url), 303);
  await startSession(me.id, "owner");
  return NextResponse.redirect(new URL("/owner", req.url), 303);
}
