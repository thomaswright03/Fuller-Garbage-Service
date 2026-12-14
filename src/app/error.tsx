"use client";
import { useEffect } from "react";
import ProblemScreen from "@/components/ProblemScreen";

/** Shown when a page can't load: usually no signal, or the server or database can't be reached. Nobody is signed out. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <ProblemScreen title="We can't reach the server right now" lines={["This is on our side or your signal, not your login. Anything you already saved is safe.", "Wait a moment, then try again."]}>
      <button type="button" className="btn-primary w-full" onClick={() => reset()}>Try again</button>
      <button type="button" className="btn-secondary w-full" onClick={() => window.location.reload()}>Reload the page</button>
      {error.digest && <p className="mt-2 text-xs text-[var(--muted)]">If this keeps happening, tell an owner this code: {error.digest}</p>}
    </ProblemScreen>
  );
}
