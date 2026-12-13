"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/** Renders children on <body>, so fixed overlays aren't trapped by an animated (transformed) page wrapper. */
export default function Portal({ children }: { children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setEl(document.body), []);
  return el ? createPortal(children, el) : null;
}
