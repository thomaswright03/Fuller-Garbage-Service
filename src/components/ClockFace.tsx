"use client";
import { useEffect, useState } from "react";

/** Big running timer for today's hours. */
export default function ClockFace({ openSince, closedTodayHours }: { openSince: string | null; closedTodayHours: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!openSince) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [openSince]);
  const running = openSince ? Math.max(0, (now - new Date(openSince).getTime()) / 1000) : 0;
  const secs = Math.floor(closedTodayHours * 3600 + running);
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
  return (
    <div className="relative grid place-items-center h-48 w-48 rounded-full border-[6px] border-[var(--border)]" style={openSince ? { borderColor: "var(--accent)" } : undefined}>
      {openSince && <span className="absolute inset-[-6px] rounded-full border-[6px] border-[var(--accent)] opacity-40 animate-ping" style={{ animationDuration: "2.4s" }} aria-hidden />}
      <div className="text-center">
        <div className="text-4xl font-bold num tracking-tight" suppressHydrationWarning>{h}:{String(m).padStart(2, "0")}<span className="text-xl text-[var(--muted)]">:{String(s).padStart(2, "0")}</span></div>
        <div className="mt-1 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">{openSince ? "On the clock" : "Today"}</div>
      </div>
    </div>
  );
}
