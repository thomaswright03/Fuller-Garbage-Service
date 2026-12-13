export type NavItem = { href: string; label: string; icon: string; children?: NavItem[] };
export type NavGroup = { title?: string; items: NavItem[] };

/** The owner portal's menu (owner.… site). */
export const OWNER_PORTAL: NavGroup[] = [
  { items: [
    { href: "/owner", label: "Dashboard", icon: "home" },
    { href: "/owner/customers", label: "Customers", icon: "customers" },
    { href: "/owner/problems", label: "Problems", icon: "flag" },
  ] },
  { title: "Work as me", items: [
    { href: "/owner/go/knock", label: "Door Knocker", icon: "door" },
    { href: "/owner/go/crew", label: "Can Crew", icon: "truck" },
  ] },
  { title: "Can crew", items: [
    { href: "/owner/crew", label: "Dispatch", icon: "truck" },
    { href: "/owner/crew/routes", label: "Route order", icon: "navigate" },
    { href: "/owner/zones", label: "Zones", icon: "map" },
  ] },
  { title: "Door knocking", items: [
    { href: "/owner/knocking", label: "Pins map", icon: "pin" },
    { href: "/owner/turf", label: "Turf", icon: "map" },
    { href: "/owner/leaderboard", label: "Leaderboard", icon: "trophy" },
  ] },
  { title: "Team & money", items: [
    { href: "/owner/people", label: "People", icon: "users" },
    { href: "/owner/payouts", label: "Payouts", icon: "dollar" },
    { href: "/owner/money", label: "Money", icon: "bars" },
  ] },
  { items: [{ href: "/owner/settings", label: "Settings", icon: "settings" }] },
];
