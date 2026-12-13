"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const OWNER = [
  { href: "/", label: "Today", icon: "🏠" },
  { href: "/knock", label: "Knock", icon: "🚪" },
  { href: "/clients", label: "Clients", icon: "👥" },
  { href: "/map", label: "Map", icon: "🗺️" },
  { href: "/more", label: "More", icon: "☰" },
];
const EMPLOYEE = [
  { href: "/", label: "Today", icon: "🏠" },
  { href: "/route", label: "Route", icon: "🛻" },
  { href: "/knock", label: "Knock", icon: "🚪" },
  { href: "/me", label: "Me", icon: "💵" },
];

const KNOCKER = [
  { href: "/knock", label: "Knock", icon: "🚪" },
  { href: "/comebacks", label: "Come-backs", icon: "🔁" },
  { href: "/stats", label: "Stats", icon: "📈" },
  { href: "/money", label: "Money", icon: "💵" },
  { href: "/pitch", label: "Pitch", icon: "🗣️" },
];

export default function Nav({ role }: { role: string }) {
  const path = usePathname();
  const items = role === "owner" ? OWNER : role === "knocker" ? KNOCKER : EMPLOYEE;
  return (
    <nav className="fixed bottom-0 inset-x-0 z-[1000] bg-white border-t border-gray-200 pb-[env(safe-area-inset-bottom)]">
      <ul className="flex max-w-3xl mx-auto">
        {items.map((it) => {
          const active = it.href === "/" ? path === "/" : path.startsWith(it.href);
          return (
            <li key={it.href} className="flex-1">
              <Link href={it.href} className={`flex flex-col items-center py-2 text-xs ${active ? "text-green-700 font-semibold" : "text-gray-500"}`}>
                <span className="text-xl leading-6">{it.icon}</span>
                {it.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
