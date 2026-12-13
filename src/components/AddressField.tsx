"use client";
import { useEffect, useState } from "react";
import Icon from "./Icon";

export type Pin = { lat: number; lng: number; address?: string; key: number };

/** Address input with a "use my location" button. Writes hidden lat/lng fields. */
export default function AddressField({
  defaultAddress = "",
  defaultLat,
  defaultLng,
  autoLocate = false,
  pin,
}: {
  defaultAddress?: string;
  defaultLat?: number | null;
  defaultLng?: number | null;
  autoLocate?: boolean;
  /** A spot picked on a map. Each new key overwrites the address and map pin. */
  pin?: Pin | null;
}) {
  const [address, setAddress] = useState(defaultAddress);
  const [lat, setLat] = useState(defaultLat != null ? String(defaultLat) : "");
  const [lng, setLng] = useState(defaultLng != null ? String(defaultLng) : "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [fromGps, setFromGps] = useState(false);

  useEffect(() => {
    if (!pin) return;
    setLat(String(pin.lat));
    setLng(String(pin.lng));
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
      <label className="label">Address</label>
      <div className="flex gap-2">
        <input
          name="address"
          className="input"
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            // A typed address for a different house: let the server look it up again.
            // If the pin came from GPS at the door, keep it (it's more accurate).
            if (!fromGps) {
              setLat("");
              setLng("");
            }
          }}
          placeholder="123 Main St, Town"
          required
        />
        <button type="button" onClick={locate} disabled={busy} className="btn-secondary shrink-0" aria-label="Use my location">
          <Icon name="pin" size={17} />
        </button>
      </div>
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
