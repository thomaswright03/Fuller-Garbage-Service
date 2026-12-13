import { redirect } from "next/navigation";

/** Old Route address: the can crew pages live under /crew now. */
export default async function RoutePage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  redirect(kind === "in" || kind === "out" ? `/crew?run=${kind}` : "/crew");
}
