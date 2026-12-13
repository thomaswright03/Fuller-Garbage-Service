"use client";
import { useActionState, useState } from "react";
import { saveNickname } from "@/app/actions";
import { CardTitle } from "./ProfileHeader";

/** Optional nickname; the leaderboard shows it instead of the real name when "Display nickname" is on. */
export default function NicknameForm({ nickname, useNickname }: { nickname: string | null; useNickname: boolean }) {
  const [state, action, pending] = useActionState(saveNickname, undefined);
  const [nick, setNick] = useState(nickname || "");
  const [show, setShow] = useState(useNickname);
  const has = nick.trim().length > 0;
  // The checkbox is re-mounted after each save: React resets the form after a server action,
  // which would otherwise leave it showing unchecked while it's actually on.
  return (
    <form action={action} className="card space-y-3">
      <div>
        <CardTitle icon="trophy">Nickname</CardTitle>
        <p className="text-sm text-[var(--muted)] mt-1">Optional, up to 20 characters. Shows on the leaderboard instead of your name.</p>
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
        <div className="relative flex-1">
          <input name="nickname" className="input w-full pr-14" placeholder="e.g. The Closer" maxLength={20} value={nick} onChange={(e) => setNick(e.target.value)} aria-describedby="nick-count" />
          <span id="nick-count" className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs num ${nick.length >= 20 ? "text-amber-600" : "text-[var(--muted)]"}`}>{nick.length}/20</span>
        </div>
        <label className={`flex items-center gap-2 text-sm font-medium whitespace-nowrap select-none ${has ? "cursor-pointer" : "opacity-40 cursor-not-allowed"}`}>
          <input key={state?.ok || state?.error || "init"} type="checkbox" name="use_nickname" className="h-4 w-4 accent-[var(--accent)]" disabled={!has} checked={has && show} onChange={(e) => setShow(e.target.checked)} />
          Display nickname
        </label>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm">{state?.error ? <span className="text-red-700">{state.error}</span> : state?.ok ? <span className="text-green-700">{state.ok}</span> : null}</span>
        <button className="btn-primary py-2 px-4" disabled={pending}>{pending ? "Saving…" : "Save nickname"}</button>
      </div>
    </form>
  );
}
