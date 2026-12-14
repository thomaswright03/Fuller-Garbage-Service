import { isOwnerView, requireUser, ROLE_LABEL } from "@/lib/auth";
import ThemePicker from "@/components/ThemePicker";
import { logout } from "../../actions";

export const metadata = { title: "Settings" };

export default async function Settings() {
  const me = await requireUser();
  return (
    <div className="space-y-4">
      <h1 className="h1">Settings</h1>
      <div className="card space-y-3">
        <div>
          <h2 className="h2">Preview</h2>
          <p className="muted">Pick how the app looks. It&apos;s saved on this device.</p>
        </div>
        <ThemePicker />
      </div>
      <div className="card">
        <h2 className="h2">Signed in as</h2>
        <p>{me.name} <span className="muted">• {ROLE_LABEL[me.role] || me.role}</span></p>
      </div>
      {(await isOwnerView()) ? <a href="/owner" className="btn-secondary w-full md:hidden">Back to owner</a> : <form action={logout} className="md:hidden"><button className="btn-secondary w-full">Log out</button></form>}
    </div>
  );
}
