export type NavItem = { href: string; label: string; icon: string; children?: NavItem[] };
export type NavGroup = { title?: string; items: NavItem[] };

/** The owner portal's menu (owner.… site). */
export const OWNER_PORTAL: NavGroup[] = [
  // Dashboard, Customers, Problems, Dispatch, Route order, People, Payouts and Money are hidden
  // for now (pages still exist at their addresses).
  { title: "Work as me", items: [
    { href: "/owner/go/knock", label: "Door Knocker", icon: "door" },
    { href: "/owner/go/crew", label: "Can Crew", icon: "truck" },
  ] },
  { title: "Can crew", items: [
    { href: "/owner/zones", label: "Zones", icon: "map", children: [
      { href: "/owner/zones", label: "Your zones", icon: "map" },
      { href: "/owner/zones/run", label: "1. Run zoning", icon: "sparkle" },
      { href: "/owner/zones/stragglers", label: "2. Stragglers & moves", icon: "pin" },
      { href: "/owner/zones/crew", label: "3. Assign crew", icon: "users" },
    ] },
    { href: "/owner/crew/status", label: "Status page", icon: "bars" },
  ] },
  { title: "Door knocking", items: [
    { href: "/owner/knocking", label: "Pins map", icon: "pin" },
    { href: "/owner/knocking/areas", label: "Assign an area", icon: "flag" },
    { href: "/owner/leaderboard", label: "Leaderboard", icon: "trophy" },
  ] },
  { title: "Operations", items: [
    { href: "/owner/customers", label: "Customers", icon: "customers" },
    { href: "/owner/people", label: "Employees", icon: "users" },
    { href: "/owner/bottleneck", label: "Bottleneck", icon: "flag" },
  ] },
  { title: "Finances", items: [
    { href: "/owner/payments", label: "Payments", icon: "check" },
    { href: "/owner/payouts", label: "Payouts", icon: "dollar" },
    { href: "/owner/money", label: "Financial status", icon: "chart", children: [
      { href: "/owner/money", label: "Overview", icon: "chart" },
      { href: "/owner/money/revenue", label: "Revenue", icon: "dollar" },
      { href: "/owner/money/costs", label: "Costs", icon: "bars" },
    ] },
  ] },
  { items: [{ href: "/owner/profile", label: "Profile", icon: "user" }, { href: "/owner/settings", label: "Settings", icon: "settings" }] },
];
