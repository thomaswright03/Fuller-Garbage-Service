import { redirect } from "next/navigation";

/** The old hand-drawn zone map is retired: zones are made by Run zoning and edited from the Zones list. */
export default function Page() {
  redirect("/owner/zones");
}
