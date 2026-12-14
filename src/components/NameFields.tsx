/**
 * Separate First name and Last name boxes for a customer. A name saved earlier as one line is split at its
 * first space, so "Pat Van Dyke" opens as Pat / Van Dyke.
 */
export default function NameFields({ name, required = false, lastRequired = required }: { name?: string | null; required?: boolean; lastRequired?: boolean }) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  const first = parts[0] || "", last = parts.slice(1).join(" ");
  return (
    <div className="grid grid-cols-2 gap-3">
      <div>
        <label className="label" htmlFor="nf-first">First name</label>
        <input id="nf-first" name="first_name" className="input" defaultValue={first} required={required} maxLength={40} autoComplete="off" />
      </div>
      <div>
        <label className="label" htmlFor="nf-last">Last name</label>
        <input id="nf-last" name="last_name" className="input" defaultValue={last} required={lastRequired} maxLength={40} autoComplete="off" />
      </div>
    </div>
  );
}
