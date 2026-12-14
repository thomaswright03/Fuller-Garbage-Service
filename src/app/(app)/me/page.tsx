import { redirect } from "next/navigation";

export const metadata = { title: "My pay" };

/** Old Profile address: everything now lives under /profile. */
export default async function Me({ searchParams }: { searchParams: Promise<{ u?: string }> }) {
  const { u } = await searchParams;
  redirect(u ? `/profile/stats?u=${encodeURIComponent(u)}` : "/profile");
}
