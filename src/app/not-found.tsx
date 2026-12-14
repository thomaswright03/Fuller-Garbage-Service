import Link from "next/link";
import ProblemScreen from "@/components/ProblemScreen";

export const metadata = { title: "Page not found" };

/** Any address that doesn't exist. Offers each front door, since we can't tell which portal they came from. */
export default function NotFound() {
  return (
    <ProblemScreen title="That page isn't here" lines={["The link may be old, or the address has a typo."]}>
      <Link href="/my" className="btn-primary w-full">Customers: my account</Link>
      <Link href="/" className="btn-secondary w-full">Door knockers</Link>
      <Link href="/crew" className="btn-secondary w-full">Can crew</Link>
      <Link href="/owner" className="btn-secondary w-full">Owners</Link>
    </ProblemScreen>
  );
}
