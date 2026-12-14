import Link from "next/link";
import { redirect } from "next/navigation";
import { currentCustomer } from "@/lib/customer";
import MyShell from "@/components/MyShell";
import { MyLoginForm } from "@/components/MyForms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in · The Garbage Service" };

/** Customers' front door. Staff use /login, /crew/login and /owner/login. */
export default async function MyLogin() {
  if (await currentCustomer()) redirect("/my");
  return (
    <MyShell title="Customer sign in" sub="See your can updates and pay your bill."
      foot={<>First time here? Use the link we emailed or texted you, or <Link href="/my/forgot" className="font-semibold text-[var(--accent-text)]">get a new link</Link>.</>}>
      <MyLoginForm />
    </MyShell>
  );
}
