"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const EVERY_MS = 4000, GIVE_UP_MS = 20 * 60 * 1000;

/** Asks the server again every few seconds while the page is open, and stops after 20 minutes. */
export default function WaitingPoll() {
  const router = useRouter();
  const [stopped, setStopped] = useState(false);
  useEffect(() => {
    if (stopped) return;
    const began = Date.now();
    const t = setInterval(() => {
      if (Date.now() - began > GIVE_UP_MS) { setStopped(true); return; }
      if (document.visibilityState === "visible") router.refresh();
    }, EVERY_MS);
    return () => clearInterval(t);
  }, [router, stopped]);
  if (!stopped) return <p className="text-sm text-[var(--muted)]">Checking for their payment…</p>;
  return <button type="button" className="btn-secondary w-full" onClick={() => { setStopped(false); router.refresh(); }}>Check again</button>;
}
