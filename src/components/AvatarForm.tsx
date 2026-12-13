"use client";
import { useRef, useState, useTransition } from "react";
import { saveAvatar } from "@/app/actions";
import Avatar from "./Avatar";
import { CardTitle } from "./ProfileHeader";

/** Pick a photo, crop it to a square in the browser, and save it as the profile picture. */
export default function AvatarForm({ name, current }: { name: string; current: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(current);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();

  async function pick(file: File) {
    setMsg({});
    try {
      const img = await createImageBitmap(file);
      const side = Math.min(img.width, img.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      canvas.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
      const url = canvas.toDataURL("image/jpeg", 0.85);
      setPreview(url);
      start(async () => {
        const r = await saveAvatar(url);
        setMsg(r.ok ? { ok: "Profile picture saved." } : { error: r.error });
      });
    } catch {
      setMsg({ error: "That file isn't a picture we can use." });
    }
  }

  function remove() {
    setPreview(null);
    setMsg({});
    start(async () => {
      const r = await saveAvatar(null);
      setMsg(r.ok ? { ok: "Profile picture removed." } : { error: r.error });
    });
  }

  return (
    <div className="card">
      <CardTitle icon="user">Profile picture</CardTitle>
      <div className="flex items-center gap-4 mt-3">
        <Avatar name={name} src={preview} className="h-20 w-20 text-xl font-semibold bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--border)]" />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary py-2" disabled={pending} onClick={() => input.current?.click()}>{preview ? "Change picture" : "Add a picture"}</button>
          {preview && <button type="button" className="btn-secondary py-2" disabled={pending} onClick={remove}>Remove</button>}
          <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ""; }} />
        </div>
      </div>
      <p className="text-sm text-[var(--muted)] mt-3">{pending ? "Saving…" : msg.ok || "Shows in the sidebar and on the leaderboard."}</p>
      {msg.error && <p className="text-red-700 text-sm mt-1">{msg.error}</p>}
    </div>
  );
}
