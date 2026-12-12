import { NextRequest, NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";

export async function GET(req: NextRequest) {
  if (!(await currentUser())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const p = req.nextUrl.searchParams;
  const headers = { "User-Agent": "CurbServiceCRM/1.0", "Accept-Language": "en" };
  try {
    if (p.get("lat") && p.get("lng")) {
      const u = new URL("https://nominatim.openstreetmap.org/reverse");
      u.searchParams.set("lat", p.get("lat")!);
      u.searchParams.set("lon", p.get("lng")!);
      u.searchParams.set("format", "json");
      u.searchParams.set("zoom", "18");
      u.searchParams.set("addressdetails", "1");
      const r = await fetch(u, { headers, cache: "no-store" });
      const j = await r.json();
      const a = j.address || {};
      const street = [a.house_number, a.road].filter(Boolean).join(" ");
      const city = a.city || a.town || a.village || a.suburb || "";
      const address = [street, city, a.state ? `${a.state} ${a.postcode || ""}`.trim() : ""].filter(Boolean).join(", ");
      return NextResponse.json({ address: address || j.display_name || "" });
    }
    const q = p.get("q");
    if (!q) return NextResponse.json({ results: [] });
    const u = new URL("https://nominatim.openstreetmap.org/search");
    u.searchParams.set("q", q);
    u.searchParams.set("format", "json");
    u.searchParams.set("limit", "5");
    u.searchParams.set("countrycodes", "us");
    const r = await fetch(u, { headers, cache: "no-store" });
    const j = (await r.json()) as { lat: string; lon: string; display_name: string }[];
    return NextResponse.json({ results: j.map((x) => ({ lat: Number(x.lat), lng: Number(x.lon), label: x.display_name })) });
  } catch {
    return NextResponse.json({ error: "lookup failed" }, { status: 502 });
  }
}
