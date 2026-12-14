"use client";
import { useState, useTransition } from "react";
import { resendSignupLink } from "@/app/actions";

/** "Send link again" for a customer who says the text or email never arrived. */
export default function ResendLink({ clientId }: { clientId: number }) {
  const [pending, start] = useTransition();
  const [said, setSaid] = useState<{ ok?: string; error?: string } | null>(null);
  return (
    <div className="space-y-2">
      <button type="button" className="btn-secondary w-full" disabled={pending} onClick={() => start(async () => setSaid(await resendSignupLink(clientId)))}>
        {pending ? "Sending…" : "Send link again"}
      </button>
      {said && <p role={said.error ? "alert" : "status"} className={`text-sm ${said.error ? "text-red-600" : "text-green-700"}`}>{said.ok ?? said.error}</p>}
    </div>
  );
}
