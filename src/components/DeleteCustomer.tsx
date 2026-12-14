"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { deleteClient } from "@/app/actions";

const SECONDS = 10;

/**
 * Delete a customer (hide them; an owner can bring them back or erase them for good later), the careful way: the first tap asks, the second tap confirms, and then an Undo
 * bar counts down 10 seconds before anything happens. Undo, or leaving the page, calls it off.
 */
export default function DeleteCustomer({ id, name }: { id: number; name: string }) {
  const [step, setStep] = useState<"idle" | "confirm" | "counting">("idle");
  const [left, setLeft] = useState(SECONDS);
  const [deleting, start] = useTransition();
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => { if (timer.current) clearInterval(timer.current); timer.current = null; };
  useEffect(() => stop, []);

  // The confirm step goes back to normal by itself if nobody taps again.
  useEffect(() => {
    if (step !== "confirm") return;
    const t = setTimeout(() => setStep("idle"), 6000);
    return () => clearTimeout(t);
  }, [step]);

  function begin() {
    const until = Date.now() + SECONDS * 1000;
    setLeft(SECONDS);
    setStep("counting");
    stop();
    timer.current = setInterval(() => {
      const s = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(s);
      if (s > 0) return;
      stop();
      const fd = new FormData();
      fd.set("id", String(id));
      start(() => deleteClient(fd));
    }, 200);
  }

  if (step === "counting") {
    return (
      <>
        <button type="button" className="btn-danger mt-2 w-full" disabled>{deleting ? "Deleting…" : `Deleting in ${left}…`}</button>
        <div className="pointer-events-none fixed inset-x-3 bottom-24 z-[1200] flex justify-center md:inset-x-auto md:bottom-6 md:right-6" aria-live="polite">
          <div className="pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-lg)]">
            <div className="flex items-center gap-3 px-4 py-3">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-red-100 text-sm font-bold text-red-700 num" aria-label={`${left} seconds left`}>{left}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{deleting ? `Deleting ${name}…` : `Deleting ${name}`}</span>
              {!deleting && (
                <button type="button" className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-bold text-[var(--accent-text)] hover:bg-[var(--surface-2)]"
                  onClick={() => { stop(); setStep("idle"); }}>
                  Undo
                </button>
              )}
            </div>
            <div className="h-1 bg-[var(--border)]">
              {!deleting && <div className="h-full bg-red-500" style={{ width: "100%", animation: `undo-drain ${SECONDS * 1000}ms linear forwards` }} />}
            </div>
          </div>
        </div>
      </>
    );
  }
  return step === "confirm" ? (
    <button type="button" className="mt-2 w-full rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-700" onClick={begin}>
      Tap again to delete {name}
    </button>
  ) : (
    <button type="button" className="btn-danger mt-2 w-full" onClick={() => setStep("confirm")}>Delete customer (you can bring them back)</button>
  );
}
