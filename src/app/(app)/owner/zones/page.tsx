import ZonesStep from "./ZonesStep";

export const metadata = { title: "Zones" };
export const dynamic = "force-dynamic";

/** Zones opens on the list of your zones. The three steps are the setup flow. */
export default function Page() {
  return <ZonesStep step={0} />;
}
