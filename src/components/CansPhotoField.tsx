"use client";
import { useRef, useState } from "react";
import Icon from "./Icon";
import { shrinkImage } from "@/lib/shrinkImage";

/**
 * "Where the cans are" photo on the signup form. Opens the camera on a phone, a file picker on a laptop.
 * The shrunken photo rides along in a hidden field named cans_photo.
 */
export default function CansPhotoField({ required, existing }: { required: boolean; existing?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setErr("");
    try {
      setUrl(await shrinkImage(file));
    } catch {
      setErr("That photo didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={box}>
      <div className="flex items-baseline justify-between">
        <label className="label mb-0">Photo of where the cans are</label>
        <span className={`text-xs font-semibold ${required ? "text-[var(--accent-text)]" : "text-[var(--muted)]"}`}>{required ? "Required" : existing ? "Optional · replaces the current one" : "Optional"}</span>
      </div>
      <p className="text-xs text-[var(--muted)] mt-0.5 mb-2">Side yard, garage, behind a gate. The can crew sees this at the house.</p>
      <input type="hidden" name="cans_photo" value={url} />
      {/* Stops the form from sending (and wiping what was typed) until there's a photo. */}
      {required && (
        <input aria-hidden tabIndex={-1} required value={url} onChange={() => {}} className="sr-only"
          onInvalid={(e) => { e.preventDefault(); setErr("Take a picture of where the cans are kept before signing them up."); box.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }} />
      )}
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPick} />
      {url ? (
        <div className="relative overflow-hidden rounded-xl border border-[var(--border)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="Where the cans are kept" className="w-full max-h-64 object-cover" />
          <div className="absolute inset-x-0 bottom-0 flex justify-between items-center gap-2 bg-gradient-to-t from-black/70 to-transparent p-2.5 pt-8">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-white"><Icon name="check" size={16} strokeWidth={2.6} />Photo added</span>
            <button type="button" onClick={() => input.current?.click()} className="rounded-lg bg-white/90 px-3 py-1.5 text-sm font-semibold text-gray-900 hover:bg-white">Retake</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()} disabled={busy}
          className={`w-full flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed py-6 transition-colors ${required ? "border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent-text)]" : "border-[var(--border-strong)] text-[var(--muted)]"} hover:border-[var(--accent)]`}>
          <Icon name="camera" size={26} />
          <span className="font-semibold">{busy ? "Getting the photo…" : "Take a photo of the cans"}</span>
          <span className="text-xs opacity-80">Or pick one from your photos</span>
        </button>
      )}
      {err && <p className="mt-1.5 text-sm text-red-600">{err}</p>}
    </div>
  );
}
