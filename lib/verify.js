// Proving a phone number belongs to the visitor, with a 4 digit SMS code. Switched on with PHONE_OTP = on (and Ghala SMS
// set up). While it is off nothing changes on the site. While it is on, a phone number typed into a public form is not
// trusted for anything that texts it, signs it up for marketing SMS, or overwrites what we already know, until the
// visitor proves it with a code (functions/api/verify/*) or replies to one of our SMS.
// After a correct code the browser gets a signed token for that number, valid 30 days, sent with later forms as "vt".
// Settings: PHONE_OTP (on/off), VERIFY_SECRET (Secret; EMAIL_SECRET is used if it is not set).
import { smsProvider } from "./sms.js";

const DAYS30 = 30 * 864e5;
const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" }[c]));

export function otpOn(env) { return String(env.PHONE_OTP || "").toLowerCase() === "on" && !!smsProvider(env); }

async function hmac(env, s) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.VERIFY_SECRET || env.EMAIL_SECRET || "set-VERIFY_SECRET"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(s)))).slice(0, 32);
}

export async function codeHash(env, phone, code) { return hmac(env, "c|" + phone + "|" + code); }

// A random 4 digit code, never starting with 0 so it reads well in an SMS.
export function newCode() { const a = new Uint32Array(1); crypto.getRandomValues(a); return String(1000 + (a[0] % 9000)); }

// Token: v1.<phone digits>.<expiry seconds>.<signature>
export async function makeToken(env, phone, now = Date.now()) {
  const digits = String(phone).replace(/\D/g, ""), exp = Math.floor((now + DAYS30) / 1000);
  return "v1." + digits + "." + exp + "." + (await hmac(env, "t|" + digits + "|" + exp));
}

// True when `token` was issued by us for exactly this phone number and has not expired.
export async function tokenFor(env, token, phone, now = Date.now()) {
  const m = /^v1\.(\d{9,15})\.(\d{9,11})\.([A-Za-z0-9_-]{20,40})$/.exec(String(token || ""));
  if (!m || !phone || m[1] !== String(phone).replace(/\D/g, "")) return false;
  if (Number(m[2]) * 1000 < now) return false;
  const want = await hmac(env, "t|" + m[1] + "|" + m[2]);
  if (want.length !== m[3].length) return false;
  let diff = 0; for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ m[3].charCodeAt(i);
  return diff === 0;
}

export const otpText = (code) => `Ramani: Namba yako ya uthibitisho ni ${code}. Inaisha baada ya dakika 10. Usimpe mtu yeyote namba hii. Your Ramani code is ${code}.`;
