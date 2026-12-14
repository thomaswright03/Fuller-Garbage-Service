import "server-only";
import { recordFailure } from "./failures";
import { stopped } from "./switches";

/**
 * Outgoing email (Resend) and the one sign-up text (Twilio). Both are off until their environment
 * variables are set in Vercel, and neither ever throws: a failed send must never break a sign-up or a stop.
 *   RESEND_API_KEY, EMAIL_FROM (e.g. "The Garbage Service <hello@yourdomain.com>")
 *   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER (the A2P number, like +16025550123)
 *   APP_URL (optional): the address customers open, used in links. Defaults to the production Vercel address.
 */
export const BRAND = "The Garbage Service";

export function appUrl(): string {
  const set = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (set) return /^https?:\/\//.test(set) ? set : `https://${set}`;
  const v = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  return v ? `https://${v}` : "http://localhost:3000";
}

export const emailOn = () => !!process.env.RESEND_API_KEY;
export const smsOn = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);

/** Who a message is for and what it is, so a failed one can be shown to the owners in plain words. */
export type SendInfo = { clientId?: number | null; what?: string; /** An alert to an owner: ignores the stop switch and is never recorded. */ internal?: boolean };

/**
 * Sends one email. Returns false (never throws) when email is off, stopped by an owner, or the send failed;
 * a failed send is recorded for the owners. `internal` is for alerts to the owners themselves: it ignores
 * the stop switch and is never recorded.
 */
export async function sendEmail(m: { to: string; subject: string; html: string; text: string; internal?: boolean } & SendInfo): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.to)) return false;
  if (!m.internal && (await stopped("emails"))) return false;
  const failed = async (error: unknown) => { if (!m.internal) await recordFailure({ kind: "email", clientId: m.clientId, what: m.what || `Email "${m.subject}" didn't send`, error }); };
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.EMAIL_FROM || `${BRAND} <onboarding@resend.dev>`, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      const body = (await r.text()).slice(0, 300);
      console.error("Resend refused an email:", r.status, body);
      await failed(`Resend answered ${r.status}: ${body}`);
    }
    return r.ok;
  } catch (e) {
    console.error("Resend send failed:", e);
    await failed(e);
    return false;
  }
}

/** US numbers only: 10 digits, or 11 starting with 1. Returns +1XXXXXXXXXX or null. */
export function e164(phone: string | null | undefined): string | null {
  const d = (phone || "").replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d[0] === "1") return `+${d}`;
  return null;
}

export async function sendSms(to: string | null | undefined, body: string, info: SendInfo = {}): Promise<boolean> {
  const sid = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN, from = process.env.TWILIO_FROM_NUMBER;
  const num = e164(to);
  if (!sid || !token || !from || !num) return false;
  if (!info.internal && (await stopped("texts"))) return false;
  const failed = async (error: unknown) => { if (!info.internal) await recordFailure({ kind: "text", clientId: info.clientId, what: info.what || "A text didn't send", error }); };
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(from.startsWith("MG") ? { To: num, MessagingServiceSid: from, Body: body } : { To: num, From: from, Body: body }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      const text = (await r.text()).slice(0, 300);
      console.error("Twilio refused a text:", r.status, text);
      await failed(`Twilio answered ${r.status}: ${text}`);
    }
    return r.ok;
  } catch (e) {
    console.error("Twilio send failed:", e);
    await failed(e);
    return false;
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** One plain, phone-friendly email: heading, a few lines, an optional photo and one button. */
export function emailHtml(o: { heading: string; lines: string[]; photo?: { url: string; caption: string } | null; button?: { label: string; url: string } | null; footer?: string }): { html: string; text: string } {
  const html = `<!doctype html><html><body style="margin:0;background:#f6f7f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
<div style="font-size:14px;font-weight:700;color:#15803d;letter-spacing:.02em;padding:0 4px 12px">${esc(BRAND)}</div>
<div style="background:#ffffff;border:1px solid #e5e9f0;border-radius:14px;padding:24px">
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.25">${esc(o.heading)}</h1>
${o.lines.map((l) => `<p style="margin:0 0 12px;font-size:16px;line-height:1.5;color:#374151">${esc(l)}</p>`).join("\n")}
${o.photo ? `<img src="${esc(o.photo.url)}" alt="${esc(o.photo.caption)}" width="470" style="display:block;width:100%;max-width:470px;border-radius:10px;margin:4px 0 6px"><p style="margin:0 0 14px;font-size:13px;color:#6b7686">${esc(o.photo.caption)}</p>` : ""}
${o.button ? `<a href="${esc(o.button.url)}" style="display:inline-block;background:#15803d;color:#ffffff;text-decoration:none;font-weight:600;font-size:16px;padding:12px 22px;border-radius:10px;margin-top:4px">${esc(o.button.label)}</a>` : ""}
</div>
<p style="font-size:12px;line-height:1.5;color:#6b7686;padding:12px 4px 0">${esc(o.footer || `You get these because you are a customer of ${BRAND}. You can turn update emails off in your account.`)}</p>
</div></body></html>`;
  const text = [o.heading, "", ...o.lines, ...(o.photo ? [`Photo: ${o.photo.url}`] : []), ...(o.button ? ["", `${o.button.label}: ${o.button.url}`] : [])].join("\n");
  return { html, text };
}
