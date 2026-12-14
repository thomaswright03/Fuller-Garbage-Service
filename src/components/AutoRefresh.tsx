"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** Reloads the page's data every `seconds` (while the tab is visible) and shows when it last did. */
export default function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter();
  const [at, setAt] = useState<Date | null>(null);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") { router.refresh(); setAt(new Date()); } }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return <span className="text-xs text-[var(--muted)]">Updates every {seconds}s{at ? ` · last ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}` : ""}</span>;
}
