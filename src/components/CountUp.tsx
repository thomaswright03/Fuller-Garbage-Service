"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const SELECTOR = ".text-2xl.font-bold, .text-3xl.font-bold, .text-xl.font-bold";

/** After each page change, big stat numbers count up from zero to their real value. */
export default function CountUp() {
  const path = usePathname();
  const shown = useRef(path);
  useEffect(() => {
    // Only animate after moving to another page. Skipping the page we loaded on keeps the
    // numbers untouched while React hydrates (dev mode runs this effect twice on mount).
    if (shown.current === path) return;
    shown.current = path;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>(SELECTOR)).filter((el) => el.childElementCount === 0 && /\d/.test(el.textContent || ""));
    const jobs = els.map((el) => {
      const final = el.textContent || "";
      const parts = final.split(/(\d[\d,]*(?:\.\d+)?)/);
      return { el, final, parts };
    });
    const start = performance.now();
    const dur = 650;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / dur));
      const e = 1 - Math.pow(1 - t, 3);
      for (const j of jobs) {
        if (t >= 1) { j.el.textContent = j.final; continue; }
        j.el.textContent = j.parts.map((p, i) => {
          if (i % 2 === 0) return p;
          const n = Number(p.replace(/,/g, ""));
          const dec = (p.split(".")[1] || "").length;
          const v = n * e;
          return p.includes(",") || n >= 1000
            ? v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec })
            : v.toFixed(dec);
        }).join("");
      }
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); jobs.forEach((j) => (j.el.textContent = j.final)); };
  }, [path]);
  return null;
}
