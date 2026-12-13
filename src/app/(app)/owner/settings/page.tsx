import { requireOwner } from "@/lib/auth";
import { ownerSettings } from "@/lib/owner";
import ThemePicker from "@/components/ThemePicker";
import OwnerSettingsForm from "@/components/OwnerSettingsForm";
import { logout } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function OwnerSettingsPage() {
  const me = await requireOwner();
  const s = await ownerSettings();
  return (
    <div className="space-y-4 max-w-2xl">
      <h1 className="h1">Settings</h1>
      <OwnerSettingsForm s={s} />
      <div className="card space-y-3"><div><h2 className="h2">Look</h2><p className="muted">Light or dark. Saved on this device.</p></div><ThemePicker /></div>
      <div className="card flex items-center justify-between gap-3">
        <div><h2 className="h2">Signed in as</h2><p className="muted">{me.name} · owner</p></div>
        <form action={logout}><button className="btn-secondary py-2">Log out</button></form>
      </div>
    </div>
  );
}
