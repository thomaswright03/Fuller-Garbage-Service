import ZonesStep from "../ZonesStep";

export const metadata = { title: "Zone run" };
export const dynamic = "force-dynamic";

export default function Page() {
  return <ZonesStep step={1} />;
}
