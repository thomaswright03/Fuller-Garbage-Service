import { redirect } from "next/navigation";

export const metadata = { title: "Assign an area" };

/** Turf moved into the Pins map ("Draw knocking zone"). */
export default function OldTurf() {
  redirect("/owner/knocking/areas");
}
