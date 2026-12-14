/**
 * The "Latest Update" card in owner Settings. Replace the whole thing after every round of changes:
 * the date, what a person would notice (frontend first, with where to find it), then everything else.
 */
export const LATEST_UPDATE = {
  date: "2026-12-14",
  frontend: [
    "Door knocker map: a blue dot now shows where you are and follows you as you walk. The map jumps to you once when it opens, and a round button in the bottom right corner brings it back to you. Your phone will ask to allow location the first time. Your location is not saved or shown to anyone else.",
    "Profile, Nickname: nicknames are now limited to 15 characters (was 20). A longer one from before stays until its owner changes it.",
    "Door sign-up: after a door knocker taps to create the customer, a new page opens that says \"Waiting for (name) to pay\". It shows three steps (link sent, password picked, paid), checks by itself every few seconds, and turns green when the payment comes in. A \"Send link again\" button is there for a customer who says they never got it (at most 3 times, a minute apart). There is a small \"They'll pay later. Keep knocking\" link underneath.",
    "Sign-up forms (door knock form, add a customer, invite an employee): the name is now two boxes, First name and Last name. A new customer needs both.",
    "Leaderboard: a deleted customer no longer counts as a sign-up. Their door pin goes back to \"Interested\", and counts again if you bring the customer back. Pins left as \"Customer\" with no customer behind them were fixed the same way.",
  ],
  other: [
    "The same fix corrects the other sign-up counts that read the door pins (knocker stats, results, bottleneck).",
    "3 more automated tests, 92 in all.",
  ],
};
