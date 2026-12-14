/**
 * The "Latest Update" card in owner Settings. Replace the whole thing after every round of changes:
 * the date, what a person would notice (frontend first, with where to find it), then everything else.
 */
export const LATEST_UPDATE = {
  date: "2026-12-14",
  frontend: [
    "Deleting a customer now hides them instead of wiping them. Their details are kept so you can reach out later. Find them under Customers, Status: Deleted. On their page you can bring them back, or \"Erase for good\" (owner PIN).",
    "Owner Settings, new Deleted box (owner PIN): a deleted payment, payout or cost is kept there. \"Put back\" restores it exactly; \"Erase\" wipes it.",
    "Owner Settings, new Backup box (owner PIN): \"Download a backup\" saves everything except photos as one file.",
    "Photos: the crew's photo of a stop is now kept for 24 hours and then deleted on its own. The customer sees it in their portal and email for that day, and the email says so. The record of who did the stop and when is kept.",
    "Photos: the door knocker's photo of where the cans go is kept for as long as the customer is with us. A day after a customer is cancelled, all their photos are deleted (Undo within the day keeps them).",
    "Owner Settings, Stop switches: stopping card payments now also pauses every autopay that is already running in Stripe, and starting again resumes them. It tells you how many were paused.",
    "Customer page (owner): new \"Turn autopay off\" link under Customer account. It stops their card being charged without cancelling their service. Needs the owner PIN.",
    "Deleting a customer: if Stripe won't turn their autopay off, they are not deleted and a red note says why, so nobody is deleted while their card keeps being charged.",
    "Owner Settings: a yellow number on Settings in the menu, and a line at the top of the page, when a payment, email or text has failed. The details still need the PIN.",
    "Owner Settings, Needs a look: a failed email or text has a \"Send their link again\" button, and a new \"Who gets told\" box shows which owners are emailed, with a button to text the owners too.",
    "Status page (/admin): new row for the emails customers get when their cans go out and come back.",
  ],
  other: [
    "Payouts loads faster: earlier pay periods with no work and no payments are skipped instead of being added up each time. The status page now says when the running version was built.",
    "Money: every amount that is multiplied, split or added up (payouts, door knocking pay, what's owed, profit shares) is now rounded to the cent, with a test that proves totals can't drift.",
    "A can update email that never went out (for example the server stopped early) is now sent with the crew's next tap instead of being lost.",
    "23 more automated tests, 76 in all: door sign-ups (including two people signing the same house at once), the crew's done tap and undo, crew pay per zone run, payments by hand, autopay when a customer cancels, and the payments stop switch.",
  ],
};
