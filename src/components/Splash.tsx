"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import BrandLogo from "./BrandLogo";

const clearFlag = () => { document.cookie = "splash=; path=/; max-age=0"; };
const RUN_MS = 3200; // when the exit starts
const EXIT_MS = 450;

/**
 * Full-screen logo reveal right after signing in only (not on refresh). Sign-in sets a one-time
 * "splash" cookie; the server renders the splash from it so the app never flashes first, and it's cleared here.
 * Tap or click to skip. Reduced motion: a short static logo, then in.
 */
export default function Splash({ play = false }: { play?: boolean }) {
  const [phase, setPhase] = useState<"run" | "exit" | "done">(play ? "run" : "done");
  const [run, setRun] = useState(0);
  const path = usePathname();
  const prev = useRef(path);

  // Replay once when someone signs in (leaves /login for the app).
  useEffect(() => {
    if (["/login", "/crew/login", "/owner/login"].includes(prev.current) && path !== prev.current) { clearFlag(); setRun((r) => r + 1); setPhase("run"); }
    prev.current = path;
  }, [path]);

  useEffect(() => { if (play) clearFlag(); }, [play]);

  useEffect(() => {
    if (phase !== "run") return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => setPhase("exit"), reduced ? 700 : RUN_MS);
    return () => clearTimeout(t);
  }, [phase, run]);

  useEffect(() => {
    if (phase !== "exit") return;
    const t = setTimeout(() => setPhase("done"), EXIT_MS);
    return () => clearTimeout(t);
  }, [phase]);

  if (phase === "done") return null;
  return (
    <div key={run} className={`splash ${phase === "exit" ? "out" : ""}`} onClick={() => setPhase("exit")} role="presentation" aria-hidden>
      <div className="splash-row">
        <div className="splash-tile"><BrandLogo size={120} animate /></div>
        <div className="splash-word"><span>The Garbage Service</span></div>
      </div>
      <div className="splash-skip">Tap to skip</div>
    </div>
  );
}
