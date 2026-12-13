"use client";
import { useEffect, useState } from "react";

type Choice = "light" | "dark" | "auto";
const OPTIONS: { v: Choice; label: string; note: string; bg: string; fg: string }[] = [
  { v: "light", label: "Light", note: "Always light", bg: "#f4f6f4", fg: "#111827" },
  { v: "dark", label: "Dark", note: "Always dark", bg: "#0e1310", fg: "#e5e7eb" },
  { v: "auto", label: "Auto", note: "Matches your device", bg: "linear-gradient(135deg,#f4f6f4 50%,#0e1310 50%)", fg: "#6b7280" },
];

function apply(c: Choice) {
  const dark = c === "dark" || (c === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export default function ThemePicker() {
  const [choice, setChoice] = useState<Choice>("auto");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChoice((localStorage.getItem("theme") as Choice) || "auto");
  }, []);
  useEffect(() => {
    if (choice !== "auto") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => apply("auto");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [choice]);
  function pick(c: Choice) {
    setChoice(c);
    localStorage.setItem("theme", c);
    apply(c);
  }
  return (
    <div className="grid grid-cols-3 gap-3">
      {OPTIONS.map((o) => (
        <button key={o.v} type="button" onClick={() => pick(o.v)} className={`rounded-2xl border-2 p-3 text-left ${choice === o.v ? "border-green-600 ring-2 ring-green-600" : "border-gray-300"}`}>
          <div className="h-16 rounded-lg border border-gray-300 flex items-end p-2" style={{ background: o.bg }}>
            <div className="h-2 w-10 rounded-full" style={{ background: o.v === "auto" ? "#16a34a" : o.fg, opacity: 0.7 }} />
          </div>
          <div className="font-semibold mt-2">{choice === o.v ? "✓ " : ""}{o.label}</div>
          <div className="muted">{o.note}</div>
        </button>
      ))}
    </div>
  );
}
