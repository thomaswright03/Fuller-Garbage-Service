import Link from "next/link";
import MyShell from "@/components/MyShell";
import { MyForgotForm } from "@/components/MyForms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Forgot password · The Garbage Service" };

export default function MyForgot() {
  return (
    <MyShell title="Forgot your password?" sub="Enter the email or phone number on your account and we'll email you a link to pick a new one."
      foot={<Link href="/my/login" className="font-semibold text-[var(--accent-text)]">Back to sign in</Link>}>
      <MyForgotForm />
    </MyShell>
  );
}
