import ZonesStep from "../ZonesStep";

export const metadata = { title: "Zone crew" };
export const dynamic = "force-dynamic";

export default function Page() {
  return <ZonesStep step={3} />;
}
