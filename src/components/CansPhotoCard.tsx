"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Icon from "./Icon";
import { saveCansPhoto } from "@/app/actions";
import { shrinkImage } from "@/lib/shrinkImage";

/** Customer page: the "where the cans are" photo. Owners can add or replace it. */
export default function CansPhotoCard({ clientId, photo, canEdit }: { clientId: number; photo: string | null; canEdit: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  const shown = preview || photo;

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const url = await shrinkImage(file);
      setPreview(url);
      start(async () => {
        const r = await saveCansPhoto(clientId, url);
        setMsg(r.ok ? { ok: "Photo saved. The can crew will see it." } : { error: r.error });
        if (r.ok) router.refresh();
      });
    } catch {
      setMsg({ error: "That photo didn't work. Try again." });
    }
  }

  return (
    <div className="card space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="h2 flex items-center gap-2"><Icon name="camera" size={18} className="text-[var(--muted)]" />Where the cans are</h2>
        {canEdit && shown && <button type="button" disabled={pending} onClick={() => input.current?.click()} className="btn-secondary py-1.5 text-sm">{pending ? "Saving…" : "Replace"}</button>}
      </div>
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPick} />
      {shown ? (
        <a href={shown} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-[var(--border)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shown} alt="Where the cans are kept" className="w-full max-h-80 object-cover" />
        </a>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-[var(--border-strong)] py-6 text-[var(--muted)]">
          <Icon name="camera" size={24} />
          <span className="font-medium">No can photo yet</span>
          {canEdit && <button type="button" disabled={pending} onClick={() => input.current?.click()} className="btn-primary py-2 text-sm mt-1">{pending ? "Saving…" : "Add a photo"}</button>}
        </div>
      )}
      {msg?.ok && <p className="text-sm text-[var(--accent-text)]">{msg.ok}</p>}
      {msg?.error && <p className="text-sm text-red-600">{msg.error}</p>}
    </div>
  );
}
