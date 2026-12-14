"use client";
import { useState } from "react";

/** 4805551234 -> (480) 555-1234, formatted as it is typed. A leading 1 (country code) is dropped. */
export function formatPhone(raw: string | null | undefined): string {
  let d = (raw || "").replace(/\D/g, "");
  if (d.length > 10 && d[0] === "1") d = d.slice(1);
  d = d.slice(0, 10);
  if (d.length < 4) return d;
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** Phone box that formats itself and only accepts a full 10-digit number. */
export function PhoneInput({ name = "phone", defaultValue, required, id }: { name?: string; defaultValue?: string | null; required?: boolean; id?: string }) {
  const [v, setV] = useState(() => formatPhone(defaultValue));
  return (
    <input id={id} name={name} type="tel" inputMode="tel" className="input" value={v} onChange={(e) => setV(formatPhone(e.target.value))}
      autoComplete="off" required={required} placeholder="(480) 555-1234" maxLength={16}
      pattern="\(\d{3}\) \d{3}-\d{4}" title="A 10-digit phone number, like (480) 555-1234" />
  );
}

/** What counts as an email address here: something@something.tld, no spaces. The server checks the same thing. */
export const EMAIL_PATTERN = "[^\\s@]+@[^\\s@]+\\.[A-Za-z]{2,}";

/** Email box that refuses anything that isn't shaped like a real address (name@site.com). */
export function EmailInput({ name = "email", defaultValue, required, id }: { name?: string; defaultValue?: string | null; required?: boolean; id?: string }) {
  return (
    <input id={id} name={name} type="email" inputMode="email" className="input" defaultValue={defaultValue || ""} autoComplete="off" autoCapitalize="none" autoCorrect="off"
      required={required} placeholder="name@email.com" pattern={EMAIL_PATTERN} title="A full email address, like name@email.com" />
  );
}
