// POST /api/verify/start {phone, turnstile}  ·  Public. Texts a 4 digit code to the number (Ghala SMS).
// Limits: bot check (Turnstile), 5 requests a minute per visitor (lib/ratelimit.js), one code per number every 30 seconds,
// 3 codes an hour and 5 a day per number, and the site's daily SMS budget (lib/quota.js).
// The answer is the same whether or not we know the number, so this cannot be used to find out who is a Ramani lead.
import { json, phone } from "../../../lib/contact.js";
import { turnstileOk } from "../../../lib/turnstile.js";
import { otpOn, newCode, codeHash, otpText } from "../../../lib/verify.js";
import { smsAllowed } from "../../../lib/quota.js";
import { sendSms } from "../../../lib/sms.js";

export async function onRequestPost({ request, env }) {
  if (!otpOn(env)) return json({ ok: false, error: "off" }, 503);
  const b = await request.json().catch(() => ({}));
  if (!(await turnstileOk(request, env, b.turnstile))) return json({ ok: false, error: "bot_check_failed" }, 403);
  const ph = phone(b.phone);
  if (!ph) return json({ ok: false, error: "bad_phone" }, 400);
  const now = Date.now();
  const prev = await env.DB.prepare("SELECT sent_at FROM phone_codes WHERE phone = ?1").bind(ph).first().catch(() => null);
  if (prev && now - prev.sent_at < 30e3) return json({ ok: false, error: "wait", retry_after: Math.ceil((30e3 - (now - prev.sent_at)) / 1000) }, 429);
  const q = await smsAllowed(env, ph, "otp");
  if (!q.ok) return json({ ok: false, error: q.reason }, 429);
  const code = newCode();
  await env.DB.prepare("INSERT INTO phone_codes (phone, code_hash, expires_at, attempts, sent_at) VALUES (?1, ?2, ?3, 0, ?4) ON CONFLICT(phone) DO UPDATE SET code_hash = ?2, expires_at = ?3, attempts = 0, sent_at = ?4")
    .bind(ph, await codeHash(env, ph, code), now + 10 * 60e3, now).run();
  try { await sendSms(env, { to: ph, text: otpText(code), idempotencyKey: "otp_" + ph.replace(/\D/g, "") + "_" + now }); }
  catch { return json({ ok: false, error: "sms_failed" }, 502); }
  return json({ ok: true, expires_in: 600 });
}
