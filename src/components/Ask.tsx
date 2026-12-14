"use client";
import { useEffect, useRef, useState } from "react";

/**
 * The app's own "Are you sure?" box, used instead of the browser's confirm() and alert() pop-ups.
 *   if (await ask("Delete this?", { yes: "Delete", danger: true })) ...
 *   await tell("Saved, but one house is far from the rest.");
 * <AskHost /> sits once in the root layout and draws whichever question is open.
 */
type Q = { message: string; yes: string; no: string | null; danger: boolean; done: (v: boolean) => void };
let show: ((q: Q) => void) | null = null;

export function ask(message: string, o: { yes?: string; no?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((done) => {
    if (!show) return done(false);
    show({ message, yes: o.yes ?? "Yes", no: o.no ?? "Cancel", danger: !!o.danger, done });
  });
}
export function tell(message: string): Promise<void> {
  return new Promise((done) => {
    if (!show) return done();
    show({ message, yes: "OK", no: null, danger: false, done: () => done() });
  });
}

/** For a <form>: asks first, then submits for real on yes. Use as onSubmit={confirmSubmit("Delete it?")}. */
export function confirmSubmit(message: string, o: { yes?: string; danger?: boolean } = {}) {
  return (e: React.FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget;
    if (form.dataset.confirmed === "1") { delete form.dataset.confirmed; return; }
    e.preventDefault();
    ask(message, o).then((yes) => { if (yes) { form.dataset.confirmed = "1"; form.requestSubmit(); } });
  };
}

export default function AskHost() {
  const [q, setQ] = useState<Q | null>(null);
  const yes = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLElement | null>(null);
  useEffect(() => {
    show = (next) => { back.current = document.activeElement as HTMLElement | null; setQ(next); };
    return () => { show = null; };
  }, []);
  useEffect(() => { if (q) yes.current?.focus(); }, [q]);
  if (!q) return null;
  const answer = (v: boolean) => { setQ(null); q.done(v); back.current?.focus?.(); };
  return (
    <div className="fixed inset-0 z-[3000] grid place-items-center bg-black/50 p-4 animate-fade-in" onClick={() => answer(false)}
      onKeyDown={(e) => { if (e.key === "Escape") answer(false); if (e.key === "Tab" && !q.no) e.preventDefault(); }}>
      <div role="alertdialog" aria-modal="true" aria-describedby="ask-text" className="card w-full max-w-sm space-y-4 p-5 shadow-[var(--shadow-lg)]" onClick={(e) => e.stopPropagation()}>
        <p id="ask-text" className="whitespace-pre-line text-[15px] font-medium leading-snug">{q.message}</p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {q.no && <button type="button" className="btn-secondary py-2.5" onClick={() => answer(false)}>{q.no}</button>}
          <button ref={yes} type="button" className={q.danger ? "btn-primary py-2.5 !bg-red-600 !border-red-600" : "btn-primary py-2.5"} onClick={() => answer(true)}>{q.yes}</button>
        </div>
      </div>
    </div>
  );
}
