"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Owner working the cans: tonight's stops everywhere, or one zone. */
export default function ZonePicker({ zones, value }: { zones: { id: number; name: string }[]; value: number | null }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  return (
    <select aria-label="Which zone" className="input w-auto py-2 text-sm" value={value ?? ""}
      onChange={(e) => { const q = new URLSearchParams(sp.toString()); if (e.target.value) q.set("zone", e.target.value); else q.delete("zone"); router.push(`${path}?${q.toString()}`); }}>
      <option value="">All zones</option>
      {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
    </select>
  );
}
