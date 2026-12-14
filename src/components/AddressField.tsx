"use client";
import { useEffect, useState } from "react";
import Icon from "./Icon";

export type Pin = { lat: number; lng: number; address?: string; key: number };

export const CITIES = ["Phoenix", "Scottsdale"] as const;
type Parts = { street: string; city: string; zip: string };

/** "123 Main St, Phoenix, AZ 85018" -> its pieces. Anything that isn't Scottsdale counts as Phoenix. */
function parts(a: string): Parts {
  const street = /^pin at /i.test(a) ? "" : a.split(",")[0].trim();
  return { street, city: /scottsdale/i.test(a) ? "Scottsdale" : "Phoenix", zip: a.match(/\b(\d{5})(?:-\d{4})?\s*$/)?.[1] ?? "" };
}
const joined = (p: Parts) => (p.street.trim() ? `${p.street.trim()}, ${p.city}, AZ${p.zip ? ` ${p.zip}` : ""}` : "");

/**
 * Address input with a "use my location" button. Writes hidden lat/lng fields.
 * `full` (customer sign-ups) splits it into street, city (Phoenix or Scottsdale), state (always Arizona) and
 * a 5-digit zip; it is still saved as one line, "123 Main St, Phoenix, AZ 85018".
 */
export default function AddressField({
  defaultAddress = "",
  defaultLat,
  defaultLng,
  autoLocate = false,
  pin,
  full = false,
}: {
  /** Ask for street, city, state and zip separately. */
  full?: boolean;
  defaultAddress?: string;
  defaultLat?: number | null;
  defaultLng?: number | null;
  autoLocate?: boolean;
  /** A spot picked on a map. Each new key overwrites the address and map pin. */
  pin?: Pin | null;
}) {
  const [address, setAddressRaw] = useState(defaultAddress);
  const [p, setP] = useState<Parts>(() => parts(defaultAddress));
  // An address from GPS, a map pin or the one-line box: keep the split boxes in step.
  const setAddress = (a: string) => { setAddressRaw(a); setP(parts(a)); };
  const setPart = (next: Partial<Parts>) => { const np = { ...p, ...next }; setP(np); setAddressRaw(joined(np)); typed(); };
  /** A typed address for a different house: let the server look it up again. A GPS pin from the door is kept (more accurate). */
  function typed() {
    if (!fromGps) { setLat(""); setLng(""); }
  }
  const [lat, setLat] = useState(defaultLat != null ? String(defaultLat) : "");
  const [lng, setLng] = useState(defaultLng != null ? String(defaultLng) : "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [fromGps, setFromGps] = useState(false);

  useEffect(() => {
    if (!pin) return;
    setLat(String(pin.lat));
    setLng(String(pin.lng));
    // A pin dropped on the map fills the form.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFromGps(true);
    if (pin.address !== undefined) {
      setAddress(pin.address);
      setMsg(pin.address ? "Check the house number is right." : "Type the address for this pin.");
    } else {
      setMsg("Looking up the address…");
    }
  }, [pin]);

  function locate() {
    if (!navigator.geolocation) return setMsg("This phone can't share location.");
    setBusy(true);
    setMsg("Finding you…");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const la = pos.coords.latitude, ln = pos.coords.longitude;
        setLat(String(la));
        setLng(String(ln));
        setFromGps(true);
        try {
          const r = await fetch(`/api/geocode?lat=${la}&lng=${ln}`);
          const j = await r.json();
          if (j.address) setAddress(j.address);
          setMsg(j.address ? "Check the house number is right." : "Got your spot. Type the address.");
        } catch {
          setMsg("Got your spot. Type the address.");
        }
        setBusy(false);
      },
      () => {
        setBusy(false);
        setMsg("Location is blocked. Allow it in your browser settings, or type the address.");
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  return (
    <div>
      <label className="label" htmlFor="addr-street">{full ? "Street address" : "Address"}</label>
      <div className="flex gap-2">
        {full ? (
          <input id="addr-street" className="input" value={p.street} onChange={(e) => setPart({ street: e.target.value })} placeholder="123 E Main St" autoComplete="off" required />
        ) : (
          <input id="addr-street" name="address" className="input" value={address} onChange={(e) => { setAddress(e.target.value); typed(); }} placeholder="123 Main St, Town" required />
        )}
        <button type="button" onClick={locate} disabled={busy} className="btn-secondary shrink-0" aria-label="Use my location">
          <Icon name="pin" size={17} />
        </button>
      </div>
      {full && (
        <div className="mt-3 grid grid-cols-[1.3fr_1fr_1fr] gap-2">
          <div>
            <label className="label" htmlFor="addr-city">City</label>
            <select id="addr-city" className="input" value={p.city} onChange={(e) => setPart({ city: e.target.value })}>
              {CITIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="addr-state">State</label>
            <input id="addr-state" className="input bg-[var(--surface-2)] text-[var(--text-2)]" value="Arizona" readOnly tabIndex={-1} />
          </div>
          <div>
            <label className="label" htmlFor="addr-zip">Zip</label>
            <input id="addr-zip" className="input" value={p.zip} onChange={(e) => setPart({ zip: e.target.value.replace(/\D/g, "").slice(0, 5) })}
              inputMode="numeric" pattern="\d{5}" maxLength={5} placeholder="85018" title="A 5-digit zip code" autoComplete="off" required />
          </div>
          <input type="hidden" name="address" value={joined(p)} />
        </div>
      )}
      {autoLocate && !address && !busy && !msg && (
        <button type="button" onClick={locate} className="text-green-700 text-sm font-semibold mt-1">Use my location</button>
      )}
      {msg && <p className="muted mt-1">{msg}</p>}
      {fromGps && lat && (
        <p className="muted mt-1">
          Map pin set.{" "}
          <button type="button" className="text-green-700 font-semibold" onClick={() => { setFromGps(false); setLat(""); setLng(""); setMsg(""); }}>
            Clear pin
          </button>
        </p>
      )}
      <input type="hidden" name="lat" value={lat} />
      <input type="hidden" name="lng" value={lng} />
    </div>
  );
}
