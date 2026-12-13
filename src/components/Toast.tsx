"use client";
import { useEffect, useState } from "react";
import Icon from "./Icon";

/** A small message that slides in at the bottom and fades away on its own. */
export default function Toast({ message, tone = "success", ms = 3500, action }: { message: string; tone?: "success" | "info"; ms?: number; action?: React.ReactNode }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    if (!ms) return;
    const t = setTimeout(() => setShown(false), ms);
    return () => clearTimeout(t);
  }, [ms]);
  if (!shown) return null;
  return (
    <div role="status" className="toast fixed z-[3000] left-1/2 -translate-x-1/2 bottom-24 md:bottom-6 md:left-auto md:right-6 md:translate-x-0">
      <div className="animate-toast flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium shadow-[var(--shadow-lg)]">
        <span className={`grid place-items-center h-6 w-6 rounded-full ${tone === "success" ? "bg-[var(--accent)] text-white" : "bg-white/15"}`}>
          <Icon name={tone === "success" ? "check" : "repeat"} size={14} strokeWidth={2.4} />
        </span>
        <span>{message}</span>
        {action}
      </div>
    </div>
  );
}
