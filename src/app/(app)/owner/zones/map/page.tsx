import { redirect } from "next/navigation";

export const metadata = { title: "Zones map" };

/** The old hand-drawn zone map is retired: zones are made by Run zoning and edited from the Zones list. */
export default function Page() {
  redirect("/owner/zones");
}
