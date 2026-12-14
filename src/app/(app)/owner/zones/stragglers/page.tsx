import ZonesStep from "../ZonesStep";

export const metadata = { title: "Needs a zone" };
export const dynamic = "force-dynamic";

export default function Page() {
  return <ZonesStep step={2} />;
}
