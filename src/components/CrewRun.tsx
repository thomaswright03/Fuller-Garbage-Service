"use client";
import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Icon from "./Icon";
import Toast from "./Toast";
import Portal from "./Portal";
import { markStop, reportProblem, saveStopPhoto, undoStop } from "@/app/actions";
import { PROBLEM_KINDS, SKIP_PHOTO_REASONS, TZ, directionsUrl, money } from "@/lib/util";
import { shrinkImage as shrink, stampImage } from "@/lib/shrinkImage";
import type { RunData, Run } from "@/lib/crew";
import type { Stop } from "@/lib/stops";

export const SKIP_REASONS = ["Cans not out", "Gate locked", "No access", "Other"] as const;

type Override = Pick<Stop, "status" | "skip_reason" | "note" | "done_at" | "worker" | "worker_id" | "has_photo">;
type ToastState = { key: number; msg: string; tone?: "success" | "info"; undo?: Stop } | null;

const timeOf = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "");

export function Chip({ icon, children, tone }: { icon?: string; children: React.ReactNode; tone?: "accent" | "new" }) {
  const look = tone === "accent" ? "bg-[var(--accent-soft)] text-[var(--accent-text)] border-transparent"
    : tone === "new" ? "bg-sky-500/10 text-sky-700 border-sky-500/30 crew-new-chip"
    : "bg-[var(--surface-2)] text-[var(--text-2)] border-[var(--border)]";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium border ${look}`}>
      {icon && <Icon name={icon} size={12} strokeWidth={2} />}{children}
    </span>
  );
}

export function StopChips({ s }: { s: Stop }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {s.garbage && <Chip icon="bin" tone="accent">Trash</Chip>}
      {s.recycling && <Chip icon="recycle" tone="accent">Recycling</Chip>}
      <Chip>{s.cans} {s.cans === 1 ? "can" : "cans"}</Chip>
      {s.assigned_name && <Chip icon="user">Moved to {s.assigned_name.split(" ")[0]}</Chip>}
      {s.is_new && <Chip icon="sparkle" tone="new">New customer</Chip>}
    </div>
  );
}

/** Today's run for the can crew: progress, the next stop up big, the rest in driving order, and what's finished. */
export default function CrewRun({ data, meId, owner, payType }: { data: RunData; meId: number; owner: boolean; payType: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [over, setOver] = useState<Record<number, Override>>({});
  const [skipFor, setSkipFor] = useState<Stop | null>(null);
  const [problemFor, setProblemFor] = useState<Stop | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [, start] = useTransition();
  const photoInput = useRef<HTMLInputElement>(null);
  const [photoFor, setPhotoFor] = useState<Stop | null>(null);
  const [viewing, setViewing] = useState<Stop | null>(null);
  // Done = a photo of the cans where we left them (the customer gets it, with the time and date on it).
  const doneInput = useRef<HTMLInputElement>(null);
  const doneFor = useRef<Stop | null>(null);
  const [snapping, setSnapping] = useState(false);

  const stops = useMemo(() => data.stops.map((s, i) => ({ ...s, ...(over[s.id] || {}), n: i + 1 })), [data.stops, over]);
  const todo = stops.filter((s) => s.status === "todo");
  const finished = stops.filter((s) => s.status !== "todo").sort((a, b) => (b.done_at || "").localeCompare(a.done_at || ""));
  const done = stops.filter((s) => s.status === "done");
  const skipped = stops.filter((s) => s.status === "skipped");
  const total = stops.length;
  const pct = total ? Math.round((finished.length / total) * 100) : 0;
  const cansLeft = todo.reduce((a, s) => a + s.cans, 0);
  const next = todo[0];
  const label: Record<Run, string> = { out: "To the curb", in: "Back up" };
  const runHref = (r: Run) => {
    const q = new URLSearchParams(sp.toString());
    q.set("run", r);
    return `?${q.toString()}`;
  };
  const say = (msg: string, extra: Partial<NonNullable<ToastState>> = {}) => setToast({ key: Date.now(), msg, ...extra });

  // A double tap must never reach the next stop: after a stop is marked, the buttons ignore taps for a moment.
  const lastTap = useRef(0);
  const tooSoon = () => Date.now() - lastTap.current < 700;
  // A tap that couldn't be sent (no signal). Kept, photo and all, so "Try again" sends the same thing.
  const [unsent, setUnsent] = useState<{ s: Stop; status: "done" | "skipped"; reason?: string; note?: string; photo?: string | null } | null>(null);

  function act(s: Stop, status: "done" | "skipped", reason?: string, note?: string, photo?: string | null, retry = false) {
    if (!retry && tooSoon()) return;
    lastTap.current = Date.now();
    const prev = over[s.id];
    const now = new Date().toISOString();
    setUnsent(null);
    setOver((o) => ({ ...o, [s.id]: { status, skip_reason: reason ?? null, note: note ?? null, done_at: now, worker: "You", worker_id: meId, has_photo: !!photo } }));
    if (status === "done") navigator.vibrate?.(12);
    const left = todo.filter((x) => x.id !== s.id).length;
    say(status === "done" ? (left ? `Done. ${left} to go.` : "Last one done. Run complete!") : `Skipped: ${reason}`, { undo: s, tone: status === "done" ? "success" : "info" });
    const back = () => setOver((o) => { const c = { ...o }; if (prev) c[s.id] = prev; else delete c[s.id]; return c; });
    start(async () => {
      let r: Awaited<ReturnType<typeof markStop>>;
      try {
        r = await markStop(s.id, data.date, data.run, status, reason, note, photo ?? null);
      } catch {
        // No signal, or the server didn't answer: put the stop back and keep the tap so it can be sent again.
        back();
        setToast(null);
        setUnsent({ s, status, reason, note, photo });
        return;
      }
      if (r.error) {
        back();
        say(r.error, { tone: "info" });
        return;
      }
      router.refresh();
    });
  }

  function undo(s: Stop) {
    const prev = over[s.id];
    setOver((o) => ({ ...o, [s.id]: { status: "todo", skip_reason: null, note: null, done_at: null, worker: null, worker_id: null, has_photo: false } }));
    say("Undone. It's back on your list.", { tone: "info" });
    start(async () => {
      try {
        const r = await undoStop(s.id, data.date, data.run);
        if (r.error) say(r.error, { tone: "info" });
        router.refresh();
      } catch {
        setOver((o) => { const c = { ...o }; if (prev) c[s.id] = prev; else delete c[s.id]; return c; });
        say("No signal, so that wasn't undone. Try again when you have service.", { tone: "info" });
      }
    });
  }

  /** Opens the camera; the stop is marked done once the photo is taken. */
  function doneWithPhoto(s: Stop) {
    doneFor.current = s;
    doneInput.current?.click();
  }

  async function onDonePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    const s = doneFor.current;
    if (!file || !s) return;
    setSnapping(true);
    try {
      const url = await stampImage(file, `${data.run === "out" ? "Cans at the curb" : "Cans back in their spot"} · ${s.address.split(",")[0]}`, TZ);
      act(s, "done", undefined, undefined, url);
    } catch {
      say("That photo didn't work. Try again, or tap Done without a photo.", { tone: "info" });
    } finally {
      setSnapping(false);
    }
  }

  function pickPhoto(s: Stop) {
    setPhotoFor(s);
    photoInput.current?.click();
  }

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    const s = photoFor;
    if (!file || !s) return;
    try {
      const url = await stampImage(file, `${data.run === "out" ? "Cans at the curb" : "Cans back in their spot"} · ${s.address.split(",")[0]}`, TZ);
      setOver((o) => ({ ...o, [s.id]: { ...(o[s.id] || s), has_photo: true } as Override }));
      const r = await saveStopPhoto(s.id, data.date, data.run, url);
      say(r.error || "Photo saved.", { tone: r.error ? "info" : "success" });
      if (!r.error) router.refresh();
    } catch {
      say("That photo didn't work. Try again.", { tone: "info" });
    }
  }

  const mine = (s: Stop) => owner || s.worker_id === meId;

  // Time on the run: first finished stop to the last one.
  const times = finished.map((s) => s.done_at).filter(Boolean).sort() as string[];
  const minutes = times.length > 1 ? Math.round((new Date(times[times.length - 1]).getTime() - new Date(times[0]).getTime()) / 60000) : 0;

  return (
    <div className="space-y-4">
      <input ref={photoInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPhoto} />
      <input ref={doneInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={onDonePhoto} />

      {/* Run picker */}
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-1" role="tablist" aria-label="Run">
        {(["out", "in"] as Run[]).map((r) => {
          const c = data.counts[r];
          const on = data.run === r;
          return (
            <Link key={r} href={runHref(r)} role="tab" aria-selected={on} replace
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition-all ${on ? "bg-[var(--surface)] shadow-sm text-[var(--text)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}>
              <Icon name={r === "out" ? "arrowDown" : "arrowUp"} size={16} strokeWidth={2} />
              {label[r]}
              <span className={`num rounded-full px-1.5 text-xs ${on ? "bg-[var(--accent-soft)] text-[var(--accent-text)]" : "bg-[var(--border)]"}`}>{c.handled}/{c.total}</span>
            </Link>
          );
        })}
      </div>

      {data.shifted && (
        <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800"><Icon name="calendar" size={16} />Holiday week: pickup moved{data.holiday ? ` (${data.holiday})` : ""}. Follow tonight&apos;s list.</div>
      )}

      {/* Progress */}
      <div className="card hero-card relative overflow-hidden">
        <div className="absolute -right-12 -top-14 h-44 w-44 rounded-full bg-white/10" aria-hidden />
        <div className="relative flex items-center gap-4">
          <Ring pct={pct} />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-white/80">{data.run === "out" ? `Tonight · pickup is ${data.pickupDay}` : `Today · after ${data.pickupDay} pickup`}</div>
            <div className="mt-0.5 text-3xl font-bold tracking-tight num">{finished.length} <span className="text-white/70 text-xl font-semibold">of {total} done</span></div>
            <div className="mt-1 text-sm text-white/85">{todo.length ? `${todo.length} ${todo.length === 1 ? "stop" : "stops"} · ${cansLeft} ${cansLeft === 1 ? "can" : "cans"} left` : total ? "Every stop handled" : "Nothing on this run"}</div>
          </div>
        </div>
        <div className="relative mt-4 flex flex-wrap items-center gap-2">
          {data.earnedToday != null && payType !== "none" && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-sm font-medium"><Icon name="dollar" size={14} />{money(data.earnedToday)} earned today</span>
          )}
          <Link href={`/crew/map${runHref(data.run)}`} className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-sm font-semibold text-green-800 hover:bg-white/90"><Icon name="map" size={15} />Route map</Link>
        </div>
      </div>

      {total === 0 && (
        <div className="card text-center py-10">
          <span className="mx-auto grid place-items-center h-12 w-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)]"><Icon name="truck" size={24} /></span>
          <div className="mt-3 font-semibold">No stops on this run</div>
          <p className="muted mt-1 max-w-xs mx-auto">Houses show up here on the day their cans go out or come back{owner ? "." : ", for the zones you're on."}</p>
        </div>
      )}

      {/* Run complete */}
      {total > 0 && !next && (
        <div className="card space-y-3">
          <div className="flex items-center gap-3">
            <span className="grid place-items-center h-11 w-11 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-text)]"><Icon name="sparkle" size={22} /></span>
            <div>
              <div className="text-lg font-bold">Run complete</div>
              <div className="muted">Nice work. Here&apos;s your shift.</div>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Tile n={done.length} l="Done" />
            <Tile n={skipped.length} l="Skipped" />
            <Tile n={done.reduce((a, s) => a + s.cans, 0)} l="Cans" />
            <Tile n={minutes ? `${minutes}m` : "—"} l="On the run" />
          </div>
          {data.earnedToday != null && payType !== "none" && <p className="text-sm text-[var(--muted)]">Earned today: <span className="font-semibold text-[var(--text)]">{money(data.earnedToday)}</span></p>}
        </div>
      )}

      {/* Up next */}
      {next && (
        <div className="card space-y-3 border-[var(--accent)] ring-1 ring-[var(--accent)]/30">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">Up next · Stop {next.n}</span>
            {next.zone_name && <span className="flex items-center gap-1.5 text-xs text-[var(--muted)]"><span className="h-2 w-2 rounded-full" style={{ background: next.zone_color || "var(--accent)" }} />{next.zone_name}</span>}
          </div>
          <div>
            <div className="text-xl font-bold leading-tight">{next.address}</div>
            <div className="muted mt-0.5">{next.name}</div>
          </div>
          <StopChips s={next} />
          {next.access_notes && (
            <div className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800"><Icon name="lock" size={16} className="shrink-0 mt-0.5" /><span>{next.access_notes}</span></div>
          )}
          {next.photo_v ? (
            <button type="button" onClick={() => setViewing(next)} className="group relative block w-full overflow-hidden rounded-xl border border-[var(--border)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={canPhoto(next)} alt={`Where the cans are at ${next.address}`} className="w-full aspect-[16/7] object-cover transition-transform duration-300 group-hover:scale-[1.02]" />
              <span className="absolute left-2 bottom-2 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 text-xs font-semibold text-white"><Icon name="camera" size={13} />Where the cans are · tap to enlarge</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] px-3 py-2 text-sm text-[var(--muted)]"><Icon name="camera" size={15} />No can photo yet</div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <a href={directionsUrl(next)} target="_blank" rel="noreferrer" className="btn-secondary"><Icon name="navigate" size={16} />Directions</a>
            <button type="button" onClick={() => { if (!tooSoon()) setSkipFor(next); }} className="btn-secondary"><Icon name="skip" size={16} />Skip</button>
          </div>
          <button type="button" disabled={snapping} onClick={() => { if (!tooSoon()) doneWithPhoto(next); }} className="btn-primary w-full h-14 text-lg"><Icon name="camera" size={22} strokeWidth={2.2} />{snapping ? "Saving photo…" : "Take photo & done"}</button>
          <p className="text-center text-xs text-[var(--muted)]">Snap the cans {data.run === "out" ? "at the curb" : "back in their spot"}. The customer gets the photo with the time on it.</p>
          <button type="button" onClick={() => act(next, "done")} className="mx-auto flex items-center gap-1.5 text-sm font-medium text-[var(--muted)] hover:text-[var(--text)]"><Icon name="check" size={14} />Done without a photo</button>
          <button type="button" onClick={() => setProblemFor(next)} className="mx-auto flex items-center gap-1.5 text-sm font-medium text-[var(--muted)] hover:text-[var(--text)]"><Icon name="flag" size={14} />Report a problem</button>
        </div>
      )}

      {/* The rest, in driving order */}
      {todo.length > 1 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-[var(--muted)] px-1">Then · {todo.length - 1} more</h2>
          <ul className="card p-0 divide-y divide-[var(--border)] overflow-hidden">
            {todo.slice(1).map((s) => (
              <li key={s.id} className="flex items-start gap-3 px-3.5 py-3">
                <span className="mt-0.5 grid place-items-center h-7 w-7 shrink-0 rounded-full bg-[var(--surface-2)] border border-[var(--border)] text-xs font-bold num">{s.n}</span>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div>
                    <div className="font-semibold leading-snug">{s.address}</div>
                    <div className="text-sm text-[var(--muted)] truncate">{s.name}</div>
                  </div>
                  <StopChips s={s} />
                  {s.access_notes && <div className="text-xs rounded-lg bg-amber-50 text-amber-800 px-2 py-1">{s.access_notes}</div>}
                </div>
                {s.photo_v && (
                  <button type="button" onClick={() => setViewing(s)} aria-label="See where the cans are" className="shrink-0 h-14 w-14 overflow-hidden rounded-lg border border-[var(--border)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={canPhoto(s)} alt="" loading="lazy" className="h-full w-full object-cover" />
                  </button>
                )}
                <div className="flex flex-col gap-1.5 shrink-0">
                  <button type="button" onClick={() => doneWithPhoto(s)} aria-label={`Take a photo and mark ${s.address} done`} className="grid place-items-center h-11 w-11 rounded-xl border-2 border-[var(--border-strong)] text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent-text)] transition-colors"><Icon name="camera" size={20} strokeWidth={2} /></button>
                  <div className="flex gap-1">
                    <a href={directionsUrl(s)} target="_blank" rel="noreferrer" aria-label="Directions" className="grid place-items-center h-5 w-5 text-[var(--muted)] hover:text-[var(--text)]"><Icon name="navigate" size={14} /></a>
                    <button type="button" onClick={() => setSkipFor(s)} aria-label="Skip" className="grid place-items-center h-5 w-5 text-[var(--muted)] hover:text-[var(--text)]"><Icon name="skip" size={14} /></button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Finished */}
      {finished.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-[var(--muted)] px-1">Finished · {finished.length}</h2>
          <ul className="card p-0 divide-y divide-[var(--border)] overflow-hidden">
            {finished.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <span className={`grid place-items-center h-7 w-7 shrink-0 rounded-full ${s.status === "done" ? "bg-[var(--accent)] text-white" : "bg-amber-100 text-amber-800"}`}>
                  <Icon name={s.status === "done" ? "check" : "skip"} size={14} strokeWidth={2.4} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium truncate">{s.address}</div>
                  <div className="text-xs text-[var(--muted)] truncate">
                    {s.status === "done" ? `Done ${timeOf(s.done_at)}` : `Skipped · ${s.skip_reason}${s.note ? `: ${s.note}` : ""}`}
                    {owner && s.worker ? ` · ${s.worker}` : ""}
                    {s.has_photo ? " · photo" : ""}
                  </div>
                </div>
                {s.status === "done" && mine(s) && (
                  <button type="button" onClick={() => pickPhoto(s)} aria-label={s.has_photo ? "Replace photo" : "Add photo"} className={`grid place-items-center h-9 w-9 rounded-lg ${s.has_photo ? "text-[var(--accent-text)]" : "text-[var(--muted)]"} hover:bg-[var(--surface-2)]`}><Icon name="camera" size={18} /></button>
                )}
                <button type="button" onClick={() => setProblemFor(s)} aria-label={`Report a problem at ${s.address}`} className="grid place-items-center h-9 w-9 rounded-lg text-[var(--muted)] hover:bg-[var(--surface-2)]"><Icon name="flag" size={16} /></button>
                {mine(s) && <button type="button" onClick={() => undo(s)} className="text-sm font-semibold text-[var(--muted)] hover:text-[var(--text)] px-2 py-1.5">Undo</button>}
              </li>
            ))}
          </ul>
          <p className="text-xs text-[var(--muted)] px-1">Tap the camera to add or retake the photo the customer sees.</p>
        </section>
      )}

      {viewing && <Portal><PhotoViewer stop={viewing} onClose={() => setViewing(null)} /></Portal>}
      {skipFor && <Portal><SkipSheet stop={skipFor} onClose={() => setSkipFor(null)} onSkip={(reason, note, photo) => { act(skipFor, "skipped", reason, note, photo); setSkipFor(null); }} /></Portal>}
      {problemFor && <Portal><ProblemSheet stop={problemFor} date={data.date} onClose={() => setProblemFor(null)} onSent={() => { setProblemFor(null); say("Sent to the owners. Thanks.", { tone: "success" }); }} /></Portal>}

      {unsent && (
        <Portal>
          <div role="alert" className="fixed z-[3000] inset-x-3 bottom-24 md:bottom-6 md:left-auto md:right-6 md:w-[380px] rounded-xl border border-amber-500/50 bg-[var(--surface)] p-4 shadow-[var(--shadow-lg)]">
            <div className="font-semibold">That didn&apos;t save</div>
            <p className="mt-1 text-sm text-[var(--text-2)]">No signal right now. {unsent.s.address.split(",")[0]} is still on your list{unsent.photo ? ", and your photo is kept" : ""}. Try again when you have service.</p>
            <div className="mt-3 flex gap-2">
              <button type="button" className="btn-primary flex-1 py-2" onClick={() => act(unsent.s, unsent.status, unsent.reason, unsent.note, unsent.photo, true)}>Try again</button>
              <button type="button" className="btn-secondary py-2" onClick={() => setUnsent(null)}>Leave it</button>
            </div>
          </div>
        </Portal>
      )}
      {toast && (
        <Portal><Toast key={toast.key} message={toast.msg} tone={toast.tone} ms={4500}
          action={toast.undo ? <button type="button" onClick={() => { undo(toast.undo!); }} className="ml-1 rounded-lg px-2 py-1 font-semibold text-[var(--accent-text)] hover:bg-white/10"><span className="inline-flex items-center gap-1"><Icon name="undo" size={14} />Undo</span></button> : undefined} /></Portal>
      )}
    </div>
  );
}

/** Where to load a customer's cans photo from (only the crew side serves it). */
export const canPhoto = (s: Pick<Stop, "id" | "photo_v">) => `/crew/photo/${s.id}?v=${s.photo_v}`;

function PhotoViewer({ stop, onClose }: { stop: Stop; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[2600] flex flex-col bg-black/90 animate-[fade-in_160ms_ease-out]" role="dialog" aria-modal="true" aria-label="Where the cans are" onClick={onClose}>
      <div className="flex items-center justify-between gap-3 p-4 pt-[calc(1rem+env(safe-area-inset-top))] text-white">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wider text-white/60">Where the cans are</div>
          <div className="font-semibold truncate">{stop.address}</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="grid place-items-center h-10 w-10 rounded-full bg-white/10 hover:bg-white/20"><Icon name="x" size={20} /></button>
      </div>
      <div className="flex-1 min-h-0 flex items-center justify-center p-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={canPhoto(stop)} alt={`Where the cans are at ${stop.address}`} className="max-h-full max-w-full rounded-xl object-contain" />
      </div>
      {stop.access_notes && <div className="mx-4 mb-[calc(1rem+env(safe-area-inset-bottom))] rounded-xl bg-white/10 px-3 py-2 text-sm text-white">{stop.access_notes}</div>}
    </div>
  );
}

function Ring({ pct }: { pct: number }) {
  const R = 30, C = 2 * Math.PI * R;
  return (
    <div className="relative h-20 w-20 shrink-0">
      <svg viewBox="0 0 72 72" className="h-20 w-20 -rotate-90">
        <circle cx="36" cy="36" r={R} fill="none" stroke="rgba(255,255,255,.2)" strokeWidth="7" />
        <circle cx="36" cy="36" r={R} fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct / 100)} style={{ transition: "stroke-dashoffset 600ms var(--ease-out-quick)" }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-lg font-bold num">{pct}%</div>
    </div>
  );
}

function Tile({ n, l }: { n: number | string; l: string }) {
  return (
    <div className="stat-tile p-3">
      <div className="text-2xl font-bold num">{n}</div>
      <div className="text-xs text-[var(--muted)]">{l}</div>
    </div>
  );
}

function SkipSheet({ stop, onClose, onSkip }: { stop: Stop; onClose: () => void; onSkip: (reason: string, note: string, photo: string | null) => void }) {
  const [reason, setReason] = useState<string>(SKIP_REASONS[0]);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const needPhoto = SKIP_PHOTO_REASONS.includes(reason);
  const missing = reason === "Other" && !note.trim() ? "Add a note" : needPhoto && !photo ? "Take a photo first" : null;
  return (
    <Sheet label="Skip this stop" onClose={onClose}>
      <div className="text-lg font-bold">Skip this stop?</div>
      <div className="muted">{stop.address}</div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {SKIP_REASONS.map((r) => (
          <button key={r} type="button" onClick={() => setReason(r)} aria-pressed={reason === r}
            className={`rounded-xl border px-3 py-3 text-sm font-semibold text-left transition-colors ${reason === r ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>{r}</button>
        ))}
      </div>
      {needPhoto && <PhotoPick className="mt-4" label="Photo of the gate or blocked spot (needed)" value={photo} onChange={setPhoto} />}
      <label className="label mt-4" htmlFor="skip-note">Note {reason === "Other" ? "(needed)" : "(optional)"}</label>
      <textarea id="skip-note" className="input min-h-20" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Bins were locked behind the side gate" />
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
        <button type="button" disabled={!!missing} onClick={() => onSkip(reason, note.trim(), needPhoto ? photo : null)} className="btn-primary disabled:opacity-50">{missing || "Skip stop"}</button>
      </div>
    </Sheet>
  );
}

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[2500] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={label}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/45 animate-[fade-in_160ms_ease-out]" />
      <div className="relative w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[var(--surface)] border border-[var(--border)] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-[var(--shadow-lg)] animate-[fade-up_220ms_var(--ease-out-quick)]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--border-strong)] sm:hidden" />
        {children}
      </div>
    </div>
  );
}

/** Camera button that hands back a shrunk JPEG data URL. */
function PhotoPick({ label, value, onChange, className = "" }: { label: string; value: string | null; onChange: (v: string | null) => void; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className={className}>
      <div className="label">{label}</div>
      <input ref={ref} type="file" accept="image/*" capture="environment" className="hidden"
        onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; setBusy(true); try { onChange(await shrink(f)); } finally { setBusy(false); } }} />
      {value ? (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="" className="h-16 w-16 rounded-lg object-cover border border-[var(--border)]" />
          <button type="button" onClick={() => ref.current?.click()} className="btn-secondary py-2">Retake</button>
          <button type="button" onClick={() => onChange(null)} className="text-sm text-[var(--muted)] hover:text-[var(--text)]">Remove</button>
        </div>
      ) : (
        <button type="button" onClick={() => ref.current?.click()} className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--border-strong)] py-4 text-sm font-semibold text-[var(--text-2)] hover:bg-[var(--surface-2)]">
          <Icon name="camera" size={18} />{busy ? "Getting photo…" : "Take a photo"}
        </button>
      )}
    </div>
  );
}

function ProblemSheet({ stop, date, onClose, onSent }: { stop: Stop; date: string; onClose: () => void; onSent: () => void }) {
  const [kind, setKind] = useState<string>(PROBLEM_KINDS[0]);
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const needNote = kind === "Other" && !note.trim();
  return (
    <Sheet label="Report a problem" onClose={onClose}>
      <div className="text-lg font-bold">Report a problem</div>
      <div className="muted">{stop.address}</div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {PROBLEM_KINDS.map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
            className={`rounded-xl border px-3 py-3 text-sm font-semibold text-left transition-colors ${kind === k ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]" : "border-[var(--border)] hover:bg-[var(--surface-2)]"}`}>{k}</button>
        ))}
      </div>
      <PhotoPick className="mt-4" label="Photo (optional)" value={photo} onChange={setPhoto} />
      <label className="label mt-4" htmlFor="problem-note">Note {kind === "Other" ? "(needed)" : "(optional)"}</label>
      <textarea id="problem-note" className="input min-h-20" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Lid is cracked on the green can" />
      {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
        <button type="button" disabled={needNote || pending} className="btn-primary disabled:opacity-50"
          onClick={() => start(async () => { try { const r = await reportProblem(stop.id, kind, note, photo, date); if (r.error) setErr(r.error); else onSent(); } catch { setErr("No signal, so that didn't send. Your note is still here. Try again when you have service."); } })}>{pending ? "Sending…" : "Send to owners"}</button>
      </div>
    </Sheet>
  );
}
