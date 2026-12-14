"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AddressField from "@/components/AddressField";
import { EmailInput, PhoneInput } from "@/components/ContactInputs";
import KnockMap, { type KnockPin } from "@/components/KnockMap";
import ClientFields from "@/components/ClientFields";
import Toast from "@/components/Toast";
import { dotSvg } from "@/lib/dotIcons";
import { changeKnockStatus, deletePin, saveKnockNote, saveLead, undoKnock } from "../../actions";
import { LEAD_STATUS, addDays, distKm, type LatLng } from "@/lib/util";

const OPTIONS = [
  { v: "client", label: "Customer", cls: "border-sky-500 bg-sky-50 text-sky-800" },
  { v: "interested", label: "Interested", cls: "border-green-600 bg-green-50 text-green-800" },
  { v: "come_back", label: "Come back", cls: "border-amber-500 bg-amber-50 text-amber-800" },
  { v: "not_interested", label: "Not interested", cls: "border-red-500 bg-red-50 text-red-800" },
  { v: "not_home", label: "Nobody home", cls: "border-gray-400 bg-gray-50 text-gray-700" },
  { v: "no_knock", label: "Do not knock", cls: "border-gray-900 bg-gray-900 text-white", wide: true },
];

/** These knocks need a note about what happened at the door. */
export const NOTE_REQUIRED = ["not_interested", "come_back", "interested", "client", "no_knock"];
type Tap = { status: string; lat: number; lng: number };
const QUEUE_KEY = "knock_waiting";
const HEADER: Record<string, string> = {
  not_interested: "Not interested",
  come_back: "Come back",
  interested: "Interested",
  client: "New customer",
  no_knock: "Do not knock",
};

export type LeadInit = {
  id?: number;
  address?: string;
  lat?: number | null;
  lng?: number | null;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  status?: string;
  follow_up_date?: string | null;
  notes?: string | null;
};

export default function KnockForm({
  today,
  lead,
  knocks,
  zones,
  defaultPrice,
  streets,
}: {
  today: string;
  lead?: LeadInit;
  knocks?: KnockPin[];
  zones?: { id: number; name: string; color: string; polygon: LatLng[] }[];
  defaultPrice?: number;
  streets?: { name: string; lines: [number, number][][] }[];
}) {
  const [state, action, pending] = useActionState(saveLead, undefined);
  const router = useRouter();
  const [status, setStatus] = useState(lead?.status || "");
  const [note, setNote] = useState(lead?.notes || "");
  const needNote = NOTE_REQUIRED.includes(status);
  const [formKey, setFormKey] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  // Full client signup right here, unless this lead was already turned into a client.
  const signup = status === "client" && !(lead?.id && lead?.status === "client");
  const [picked, setPicked] = useState<LatLng | null>(null);
  // Map mode: tap the map, pick a dot. Only Come back and Customer open the form.
  const mapMode = !!knocks && !lead?.id;
  const [undo, setUndo] = useState<{ id: number; left: number } | null>(null);
  const [undoMsg, setUndoMsg] = useState("");

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo((u) => (u && u.left > 1 ? { ...u, left: u.left - 1 } : null)), 1000);
    return () => clearTimeout(t);
  }, [undo]);

  async function doUndo() {
    if (!undo) return;
    const r = await undoKnock(undo.id);
    setUndo(null);
    setUndoMsg(r.ok ? "Knock taken back." : r.error || "");
  }

  // Status changed from a pin's preview, with a way to put it back.
  const [changed, setChanged] = useState<{ id: number; prev: string; to: string; n: number } | null>(null);
  const [changeErr, setChangeErr] = useState("");
  async function changeStatus(id: number, st: string) {
    setChangeErr("");
    const r = await changeKnockStatus(id, st);
    if (r.ok && r.prev) setChanged((c) => ({ id, prev: r.prev!, to: st, n: (c?.n || 0) + 1 }));
    else setChangeErr(r.error || "Couldn't change it.");
  }
  async function undoChange() {
    if (!changed) return;
    const c = changed;
    setChanged(null);
    const r = await changeKnockStatus(c.id, c.prev);
    if (!r.ok) setChangeErr(r.error || "Couldn't undo.");
  }

  const [warn, setWarn] = useState("");
  function choose(p: LatLng, st: string) {
    const flagged = knocks?.find((k) => k.status === "no_knock" && distKm([k.lat, k.lng], p) < 0.02);
    setWarn(flagged && st !== "no_knock" ? `Careful: there's a Do not knock house right here${flagged.notes ? ` (${flagged.notes})` : ""}` : "");
    setUndo(null);
    setUndoMsg("");
    // A customer needs a name, address and garbage day, so that one opens the sign-up form.
    // Come back asks when, with room for a note.
    if (st === "client" || st === "come_back") {
      setPicked(p);
      setStatus(st);
      setNote("");
      setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
      return;
    }
    // Everything else saves on the ✓, by coordinates only. Notes get added later from the pin.
    setPicked(null);
    setStatus("");
    void quickSave({ status: st, lat: p[0], lng: p[1] });
  }
  // Quick taps are sent straight away. With no signal they are kept on the phone and sent again later.
  const [quick, setQuick] = useState<{ ok?: string; error?: string; leadId?: number; n: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [waiting, setWaiting] = useState<Tap[]>([]);
  const waitingRef = useRef<Tap[]>([]);
  function keep(list: Tap[]) {
    waitingRef.current = list;
    setWaiting(list);
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(list)); } catch { /* private mode: kept until the page closes */ }
  }
  async function send(t: Tap): Promise<{ sent: boolean; ok?: string; error?: string; leadId?: number }> {
    const fd = new FormData();
    fd.set("status", t.status);
    fd.set("lat", String(t.lat));
    fd.set("lng", String(t.lng));
    try {
      const r = await saveLead(undefined, fd);
      return { sent: true, ok: r?.ok, error: r?.error, leadId: r?.leadId };
    } catch {
      return { sent: false };
    }
  }
  async function quickSave(t: Tap) {
    setQuick(null);
    setSending(true);
    const r = navigator.onLine === false ? { sent: false } as Awaited<ReturnType<typeof send>> : await send(t);
    setSending(false);
    if (!r.sent) return keep([...waitingRef.current, t]);
    setQuick((q) => ({ ok: r.ok, error: r.error, leadId: r.leadId, n: (q?.n || 0) + 1 }));
    if (r.leadId) setUndo({ id: r.leadId, left: 10 });
    router.refresh();
  }
  const flushing = useRef(false);
  async function flush() {
    if (flushing.current || waitingRef.current.length === 0) return;
    flushing.current = true;
    let any = false;
    while (waitingRef.current.length > 0) {
      const r = await send(waitingRef.current[0]);
      if (!r.sent) break;
      any = true;
      keep(waitingRef.current.slice(1));
    }
    flushing.current = false;
    if (any) router.refresh();
  }
  useEffect(() => {
    const go = () => void flush();
    // Pins left over from last time (the page was closed with no signal).
    const first = setTimeout(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
        if (Array.isArray(saved) && saved.length) { waitingRef.current = saved; setWaiting(saved); }
      } catch { /* nothing saved */ }
      go();
    }, 0);
    window.addEventListener("online", go);
    const timer = setInterval(go, 15000);
    return () => { clearTimeout(first); window.removeEventListener("online", go); clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (state?.ok && !lead?.id) {
      // A saved door clears the form for the next one.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStatus("");
      setNote("");
      setPicked(null);
      setFormKey((k) => k + 1);
      setUndoMsg("");
      if (state.leadId) setUndo({ id: state.leadId, left: 10 });
      if (!mapMode) window.scrollTo({ top: 0, behavior: "smooth" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, lead?.id]);

  return (
    <div className="space-y-4">
    {knocks && <KnockMap knocks={knocks} zones={zones || []} streets={streets} picked={picked} onChoose={choose} onSaveNote={saveKnockNote} onChangeStatus={changeStatus} onDelete={deletePin} />}
    {warn && <div className="animate-slide-down flex items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 text-red-800 px-4 py-3 text-sm font-medium"><span className="inline-block h-2.5 w-2.5 rounded-full bg-gray-900" />{warn}</div>}
    {mapMode && (pending || sending) && !picked && <Toast key="saving" message="Saving…" tone="info" ms={0} />}
    {mapMode && !picked && (quick?.error || state?.error) && <p className="animate-fade-in text-sm text-red-700">{quick?.error || state?.error}</p>}
    {waiting.length > 0 && (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/60 bg-amber-400/10 px-4 py-3 text-sm font-medium text-amber-800">
        <span>No signal. {waiting.length} {waiting.length === 1 ? "pin is" : "pins are"} saved on your phone and will send by {waiting.length === 1 ? "itself" : "themselves"}. Keep this page open.</span>
        <button type="button" className="shrink-0 font-semibold underline underline-offset-2" onClick={() => void flush()}>Try now</button>
      </div>
    )}
    {mapMode && undo && !picked && (
      <Toast
        key={`undo-${undo.id}`}
        message={quick?.ok || state?.ok || "Saved"}
        ms={0}
        action={<button type="button" onClick={doUndo} className="ml-1 rounded-lg px-2.5 py-1 text-sm font-semibold bg-white/10 hover:bg-white/20 transition-colors num">Undo · {undo.left}</button>}
      />
    )}
    {changeErr && <p className="animate-fade-in text-sm text-red-700">{changeErr}</p>}
    {changed && (
      <Toast
        key={`chg-${changed.n}`}
        message={`Changed to ${LEAD_STATUS[changed.to]?.label || changed.to}`}
        ms={8000}
        action={<button type="button" onClick={undoChange} className="ml-1 rounded-lg px-2.5 py-1 text-sm font-semibold bg-white/10 hover:bg-white/20 transition-colors">Undo</button>}
      />
    )}
    {mapMode && undoMsg && !picked && <Toast key={`undone-${undoMsg}`} message={undoMsg} tone="info" />}
    {(!mapMode || picked) && (
    <form key={formKey} ref={formRef} action={action} className={`space-y-4 ${mapMode ? "animate-slide-down" : ""}`}>
      {mapMode ? null : undo ? (
        <div className="animate-slide-down rounded-xl bg-green-50 text-green-800 border border-green-200 px-4 py-3 text-sm font-medium flex items-center justify-between gap-2">
          <span>{state?.ok}</span>
          <button type="button" onClick={doUndo} className="btn-secondary min-h-0 py-1.5 px-3 text-sm num">Undo · {undo.left}</button>
        </div>
      ) : undoMsg ? (
        <div className="animate-slide-down rounded-xl bg-gray-100 text-gray-800 px-4 py-3 text-sm font-medium">{undoMsg}</div>
      ) : state?.ok && <div className="animate-slide-down rounded-xl bg-green-50 text-green-800 border border-green-200 px-4 py-3 text-sm font-medium">{state.ok}</div>}
      {lead?.id && <input type="hidden" name="id" value={lead.id} />}
      <div className="card space-y-4">
        {mapMode && picked ? (
          <>
            <div className="flex items-center justify-between">
              <h2 className="h2 flex items-center gap-2"><span dangerouslySetInnerHTML={{ __html: dotSvg(status, 22) }} />{HEADER[status] || "Knock"}</h2>
              <button type="button" className="muted underline" onClick={() => { setPicked(null); setStatus(""); }}>Cancel</button>
            </div>
            {status === "client" ? (
              <AddressField full key={picked.join(",")} defaultLat={picked[0]} defaultLng={picked[1]} />
            ) : (
              <>
                <input type="hidden" name="lat" value={picked[0]} />
                <input type="hidden" name="lng" value={picked[1]} />
              </>
            )}
          </>
        ) : (
          <AddressField full={status === "client"} defaultAddress={lead?.address} defaultLat={lead?.lat} defaultLng={lead?.lng} autoLocate={!lead?.id && !knocks} />
        )}
        <div className={mapMode ? "hidden" : ""}>
          <span className="label">What happened?</span>
          <div className="grid grid-cols-2 gap-2">
            {OPTIONS.map((o) => (
              <button
                key={o.v}
                type="button"
                onClick={() => setStatus(o.v)}
                className={`rounded-xl border-2 py-4 px-2 font-semibold ${o.wide ? "col-span-2 py-3" : ""} ${status === o.v ? o.cls + " ring-2 ring-offset-1 ring-current" : "border-gray-200 bg-white text-gray-700"}`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <input type="hidden" name="status" value={status} />
        </div>
        {status === "come_back" && (
          <div>
            <label className="label">When will you come back?</label>
            <input type="date" name="follow_up_date" className="input" defaultValue={lead?.follow_up_date || addDays(today, 3)} />
          </div>
        )}
      </div>

      <div className="card space-y-3">
        {needNote && (
          <div>
            <label className="label">{status === "come_back" ? "Note (optional)" : "What happened? (optional)"}</label>
            <textarea
              name="notes"
              className="input"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={status === "no_knock" ? "Why? e.g. No soliciting sign, asked us never to come back" : status === "not_interested" ? "e.g. Already has a service, says they do it themselves" : status === "client" ? "e.g. Signed up on the spot, wants cans on the side yard" : "e.g. Talked to the husband, wife decides, home after 5"}
            />
          </div>
        )}
        <div className={mapMode && status === "come_back" ? "hidden" : "contents"}>
        {status === "client" ? <h2 className="h2">Their info</h2> : <div className="muted">Optional</div>}
        <div>
          <label className="label">Name</label>
          <input name="name" className="input" defaultValue={lead?.name || ""} autoComplete="off" required={status === "client"} placeholder={status === "client" ? "First and last name" : ""} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Phone</label>
            <PhoneInput defaultValue={lead?.phone} required={status === "client"} />
          </div>
          <div>
            <label className="label">Email</label>
            <EmailInput defaultValue={lead?.email} />
          </div>
        </div>
        </div>
        {!needNote && (
          <div>
            <label className="label">Notes</label>
            <textarea name="notes" className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={status === "no_knock" ? "Why? e.g. No soliciting sign, asked us never to come back" : "e.g. talk to the wife, home after 5"} />
          </div>
        )}
      </div>

      {signup && <ClientFields client={{}} today={today} defaultPrice={defaultPrice} photoRequired />}

      {state?.error && <p className="text-red-700">{state.error}</p>}
      <button className="btn-primary w-full text-lg py-4" disabled={pending || !status}>
        {pending ? "Saving…" : signup ? "Sign them up" : "Save knock"}
      </button>
    </form>
    )}
    </div>
  );
}
