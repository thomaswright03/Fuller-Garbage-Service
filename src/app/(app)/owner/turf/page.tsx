import { redirect } from "next/navigation";

/** Turf moved into the Pins map ("Draw knocking zone"). */
export default function OldTurf() {
  redirect("/owner/knocking?draw=1");
}
