/**
 * The "Latest Update" card in owner Settings. Replace the whole thing after every round of changes:
 * the date, what a person would notice (frontend first, with where to find it), then everything else.
 */
export const LATEST_UPDATE = {
  date: "2026-12-14",
  frontend: [
    "Status page (/admin): three new rows track the database against Neon's free limits. Storage is always shown. Hours and data sent this month show once NEON_API_KEY and NEON_PROJECT_ID are added in Vercel. A row turns yellow from 70% of a limit, or when the month's pace would run out, and red near the limit.",
    "Status page (/admin): \"Latest backup\" now follows when an owner last used Download a backup, and turns yellow after 8 days without one.",
    "Status page (/admin): new row \"Owners are told when something fails\". It warns when an owner has no email on their profile, because failure alerts go to that email.",
    "Bringing back a deleted customer: if their house was signed up again while they were deleted, they come back as cancelled with a note, so one house never has two active customers.",
    "Customers, Status: Deleted now shows a \"Deleted\" badge on each row.",
    "Owner Settings, Download a backup: the file no longer includes sign-in passwords.",
  ],
  other: [
    "Old crew photos are now cleaned up every 30 minutes while anyone on staff is using the app, not only when the crew taps a stop.",
    "A real browser now walks the owner screens automatically on every change: sign-in, each main page at phone width, the PIN lock, a stop switch, the backup download, and the doors that must stay shut (41 checks).",
    "The one very large actions file was split into eight smaller files by area. Nothing about how the app behaves changed.",
    "6 more automated tests, 89 in all.",
  ],
};
