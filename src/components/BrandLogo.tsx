"use client";
import { useId } from "react";

/**
 * The official Wheels Up logo. With `animate`, it plays the roll-in once (about 2.5s) and rests
 * on the static logo; people with reduced motion see the static logo straight away.
 * Animation styles live in globals.css under .wu.
 */
export default function BrandLogo({ size = 32, animate = false, className = "" }: { size?: number; animate?: boolean; className?: string }) {
  const id = useId().replace(/:/g, "");
  const G = "#15803d", LG = "#bbf7d0";
  return (
    <svg className={`wu ${animate ? "play" : ""} ${className}`} width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="The Garbage Service">
      <defs>
        <clipPath id={`${id}c`}><rect width="100" height="100" rx="24" /></clipPath>
        <radialGradient id={`${id}g`} cx="30%" cy="20%" r="90%"><stop offset="0" stopColor="#22a052" /><stop offset=".55" stopColor="#15803d" /><stop offset="1" stopColor="#0f6b32" /></radialGradient>
        <linearGradient id={`${id}s`} x1="0" x2="1"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".45" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      <g className="tile"><g clipPath={`url(#${id}c)`}>
        <rect width="100" height="100" fill={`url(#${id}g)`} />
        <circle className="glow" cx="60" cy="40" r="38" fill="#fff" />
        <path className="road" d="M-10 89H110" stroke="#fff" strokeOpacity=".35" strokeWidth="2" strokeLinecap="round" />
        <ellipse className="shadow" cx="52" cy="89" rx="20" ry="2.6" fill="#052e16" />
        <path className="sp sp1" d="M30 48H12" stroke={LG} strokeWidth="4" strokeLinecap="round" />
        <path className="sp sp2" d="M28 58H8" stroke={LG} strokeWidth="4" strokeLinecap="round" />
        <path className="sp sp3" d="M28 68H14" stroke={LG} strokeWidth="4" strokeLinecap="round" />
        <g className="dust" fill="#dcfce7"><circle cx="36" cy="86" r="3" style={{ "--dx": "-7px" } as React.CSSProperties} /><circle cx="40" cy="87" r="2.4" style={{ "--dx": "-12px" } as React.CSSProperties} /><circle cx="33" cy="87" r="2" style={{ "--dx": "-4px" } as React.CSSProperties} /></g>
        <g className="mover"><g className="bob">
          <g className="tilt">
            <rect className="lid" x="36" y="22" width="40" height="7" rx="3" fill="#fff" />
            <rect className="lid" x="52" y="18.5" width="9" height="4" rx="1.5" fill="#fff" />
            <path d="M38 31h36l-3 42a3 3 0 0 1-3 2.6H44a3 3 0 0 1-3-2.6z" fill="#fff" />
            <path d="M48 40v26M56 40v26M64 40v26" stroke={G} strokeWidth="3" strokeLinecap="round" />
          </g>
          <g className="wheel"><circle cx="44" cy="80" r="7.5" fill="#fff" stroke={G} strokeWidth="3" /><path d="M44 74.5v11M38.5 80h11" stroke={G} strokeWidth="2" strokeLinecap="round" /><circle cx="44" cy="80" r="1.6" fill={G} /></g>
          <circle className="blur" cx="44" cy="80" r="9.5" fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth="2" strokeDasharray="3 4" />
        </g></g>
        <path className="spark" d="M82 20l1.6 4.4L88 26l-4.4 1.6L82 32l-1.6-4.4L76 26l4.4-1.6z" fill="#fff" />
        <rect className="shine" x="0" y="-20" width="26" height="140" fill={`url(#${id}s)`} />
      </g></g>
    </svg>
  );
}
