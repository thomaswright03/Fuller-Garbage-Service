import { NextRequest, NextResponse } from "next/server";
import { currentAdmin, tokenOk } from "@/lib/admin";
import { runChecks } from "@/lib/health";

export const dynamic = "force-dynamic";

/** The status page as JSON: for a signed-in admin, or a monitor sending "Authorization: Bearer <ADMIN_STATUS_TOKEN>". Read-only. */
export async function GET(req: NextRequest) {
  let allowed = tokenOk(req.headers.get("authorization"));
  if (!allowed) {
    try { allowed = !!(await currentAdmin()); } catch { allowed = false; }
  }
  if (!allowed) return NextResponse.json({ error: "Sign in at /admin/login, or send the status token." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json(await runChecks(), { headers: { "Cache-Control": "no-store" } });
}
