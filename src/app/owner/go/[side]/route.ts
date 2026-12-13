import { NextResponse, type NextRequest } from "next/server";
import { currentUser, startSession } from "@/lib/auth";

/** Owner portal tabs: open the door knocker or can crew portal as the signed-in owner. No second password. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ side: string }> }) {
  const me = await currentUser();
  if (!me || me.role !== "owner") return NextResponse.redirect(new URL("/owner/login", req.url));
  const { side } = await params;
  const crew = side === "crew";
  if (!crew && side !== "knock") return NextResponse.redirect(new URL("/owner", req.url));
  await startSession(me.id, crew ? "crew" : "main");
  const res = NextResponse.redirect(new URL(crew ? "/crew" : "/knock", req.url), 303);
  res.cookies.set("owner_view", crew ? "crew" : "knock", { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production" });
  return res;
}
