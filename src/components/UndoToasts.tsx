"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { undoPayout } from "@/app/actions";

const SECONDS = 10;
type Toast = { key: number; payoutId: number; label: string; until: number };
let toasts: Toast[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const remove = (key: number) => { toasts = toasts.filter((t) => t.key !== key); emit(); };

/** Show an Undo bar for a payment that was just recorded. */
export function pushUndo(payoutId: number, label: string) {
  const key = Date.now() + Math.random();
  toasts = [...toasts, { key, payoutId, label, until: Date.now() + SECONDS * 1000 }];
  emit();
  setTimeout(() => remove(key), SECONDS * 1000);
}

/**
 * Stack of Undo bars (bottom of the screen, above the phone menu). The payment is already saved;
 * Undo deletes it within 10 seconds. Leaving the page just keeps it.
 */
export default function UndoToasts() {
  const list = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => toasts, () => toasts);
  if (!list.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-24 z-[1200] flex flex-col items-center gap-2 md:inset-x-auto md:bottom-6 md:right-6 md:items-end" aria-live="polite">
      {list.map((t) => <UndoBar key={t.key} t={t} />)}
    </div>
  );
}

function UndoBar({ t }: { t: Toast }) {
  const router = useRouter();
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((t.until - Date.now()) / 1000)));
  const [busy, setBusy] = useState(false);
  const [ms] = useState(() => Math.max(0, t.until - Date.now()));
  useEffect(() => {
    const iv = setInterval(() => setLeft(Math.max(0, Math.ceil((t.until - Date.now()) / 1000))), 200);
    return () => clearInterval(iv);
  }, [t.until]);
  return (
    <div className="pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-lg)]">
      <div className="flex items-center gap-3 px-4 py-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--accent)_15%,var(--surface))] text-sm font-bold text-[var(--accent-text)] num" aria-label={`${left} seconds left`}>{left}</span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{t.label}</span>
        <button type="button" disabled={busy} className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-bold text-[var(--accent-text)] hover:bg-[var(--surface-2)] disabled:opacity-50"
          onClick={async () => { setBusy(true); await undoPayout(t.payoutId); remove(t.key); router.refresh(); }}>
          {busy ? "Undoing…" : "Undo"}
        </button>
      </div>
      <div className="h-1 bg-[var(--border)]">
        <div className="h-full bg-[var(--accent)]" style={{ width: "100%", animation: `undo-drain ${ms}ms linear forwards` }} />
      </div>
    </div>
  );
}
