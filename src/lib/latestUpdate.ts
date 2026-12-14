/**
 * The "Latest Update" card in owner Settings. Replace the whole thing after every round of changes:
 * the date, what a person would notice (frontend first, with where to find it), then everything else.
 */
export const LATEST_UPDATE = {
  date: "2026-12-14",
  frontend: [
    "Owner Settings: new Stop switches card. Stop card payments, customer emails or the sign-up text at once. It only shows after the owner PIN is entered.",
    "Owner Settings: new Needs a look list (owner PIN needed). Any card payment message, email or text that failed shows here, with the customer and a Dismiss button. Payment problems also email the owners.",
    "Owner Settings: this Latest Update card.",
    "Can crew route: if there is no signal, a \"That didn't save\" box appears with Try again, and the photo is kept. Before, the whole route was replaced by an error page.",
    "Can crew route: a double tap no longer marks the next house done.",
    "Owner Status page: the red or green banner at the top now reads properly on a phone.",
    "Everywhere: a designed \"We can't reach the server right now\" page and a \"That page isn't here\" page. A database hiccup no longer sends people to the sign-in page.",
    "Owner Financial status: the top number is now money actually collected, with what is still owed beside it and a link to Payments.",
    "Zones, Employees sign-up links, Costs, the knock map and the customer's Autopay button: confirmations now use the app's own box instead of the browser pop-up.",
    "All screens: small labels are bigger (nothing under 12px), pinch-zoom works, and each page has its own name in the browser tab.",
    "Door knocker pages say \"customer\" everywhere (was sometimes \"client\"), and the price shown is the one in Settings.",
    "Sign-in pages: the right password on the wrong page (crew on the door knocker page, or the other way round) now signs you in to the right place.",
    "New status page at /admin: is each part of the service working right now? Its own sign-in, plus the owner PIN every time. Link at the bottom of the owner controls in Settings.",
  ],
  other: [
    "The price in Settings is now the price new customers are signed up at. Editing a customer no longer resets their price.",
    "A sign-up saves the door and the customer together or not at all, and two people can't sign the same house at the same moment.",
    "The customer's \"cans are out\" email waits 20 seconds, so an Undo sends nothing.",
    "Card payments are dated by when the card was charged, not when the message arrived.",
    "Recording a payment by hand can't be doubled by a double tap.",
    "53 automated tests for the pay rules, paydays, autopay dates, Stripe messages, stop switches, the PIN and the status page, run by GitHub on every change.",
    "Removed three unused actions (one let any signed-in person mark a stop done), five template images and an unused script.",
    "README rewritten: every setting, how it deploys, how to roll back, how to restore the database.",
  ],
};
