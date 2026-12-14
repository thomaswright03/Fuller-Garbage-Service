import { redirect } from "next/navigation";

export const metadata = { title: "Stats" };

/** Stats was renamed: the leaderboard lives at /leaderboard and personal stats moved to Profile. */
export default function Stats() {
  redirect("/leaderboard");
}
