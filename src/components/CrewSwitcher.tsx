"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Owner-only: look at everyone's stops, or one crew member's run. */
export default function CrewSwitcher({ crew, value }: { crew: { id: number; name: string }[]; value: number | null }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  return (
    <select
      aria-label="Whose run"
      className="input w-auto py-2 text-sm"
      value={value ?? ""}
      onChange={(e) => {
        const q = new URLSearchParams(sp.toString());
        if (e.target.value) q.set("u", e.target.value); else q.delete("u");
        router.push(`${path}?${q.toString()}`);
      }}
    >
      <option value="">Everyone</option>
      {crew.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );
}
