// POST /api/verify/check {phone, code}  ·  Public. A correct code returns a token for that number (valid 30 days), marks the
// person's phone as verified, and turns on marketing SMS if they ticked the consent box on an earlier form with that number.
// Five wrong tries and the code is gone; a new one has to be requested.
// The form that asked for the code was already saved (the site never holds a lead back while the visitor types the code),
// so the SMS that form would have sent goes out now: forms from the last 30 minutes with this number, at most 3.
import { json, phone } from "../../../lib/contact.js";
import { otpOn, codeHash, makeToken } from "../../../lib/verify.js";
import { autoSms } from "../../../lib/autosms.js";
import { KB } from "../../../lib/kb.js";
import { makeCore } from "../../../lib/core.js";

export async function onRequestPost({ request, env }) {
  if (!otpOn(env)) return json({ ok: false, error: "off" }, 503);
  const b = await request.json().catch(() => ({}));
  const ph = phone(b.phone), code = String(b.code || "").replace(/\D/g, "");
  if (!ph || code.length !== 4) return json({ ok: false, error: "bad_input" }, 400);
  const row = await env.DB.prepare("SELECT code_hash, expires_at, attempts FROM phone_codes WHERE phone = ?1").bind(ph).first();
  const now = Date.now();
  if (!row || row.expires_at < now) return json({ ok: false, error: "expired" }, 400);
  if (row.attempts >= 5) { await env.DB.prepare("DELETE FROM phone_codes WHERE phone = ?1").bind(ph).run(); return json({ ok: false, error: "too_many_tries" }, 429); }
  if ((await codeHash(env, ph, code)) !== row.code_hash) {
    await env.DB.prepare("UPDATE phone_codes SET attempts = attempts + 1 WHERE phone = ?1").bind(ph).run();
    return json({ ok: false, error: "wrong_code", tries_left: Math.max(0, 4 - row.attempts) }, 400);
  }
  const iso = new Date(now).toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM phone_codes WHERE phone = ?1").bind(ph),
    env.DB.prepare("UPDATE people SET phone_verified_at = ?2 WHERE phone = ?1").bind(ph, iso),
    // Consent given earlier with this number, while it was not yet proven, takes effect now.
    env.DB.prepare("UPDATE people SET sms_consent = 1 WHERE phone = ?1 AND opt_out = 0 AND id IN (SELECT person_id FROM submissions WHERE data LIKE '%\"marketing_consent\":true%')").bind(ph),
  ]);
  const sent = await sendWaiting(env, ph, now).catch(() => 0);
  return json({ ok: true, token: await makeToken(env, ph, now), phone: ph, sent });
}

async function sendWaiting(env, ph, now) {
  const person = await env.DB.prepare("SELECT id FROM people WHERE phone = ?1").bind(ph).first();
  if (!person) return 0;
  const since = new Date(now - 30 * 60e3).toISOString();
  const subs = await env.DB.prepare("SELECT type, page, data FROM submissions WHERE person_id = ?1 AND received_at >= ?2 ORDER BY received_at DESC LIMIT 5").bind(person.id, since).all();
  const done = await env.DB.prepare("SELECT outcome FROM calls WHERE person_id = ?1 AND channel = 'sms' AND direction = 'outbound' AND at >= ?2").bind(person.id, since).all();
  const already = new Set((done.results || []).map((x) => x.outcome));
  let core = null, n = 0;
  for (const s of subs.results || []) {
    if (n >= 3 || already.has("auto_" + s.type)) continue;
    let d; try { d = (JSON.parse(s.data) || {}).data || {}; } catch { continue; }
    if (phone(d.phone || d.whatsapp) !== ph) continue; // only forms where the visitor typed this same number
    d._page = String(s.page || "").replace(/\.html$/, "").replace(/[^a-z0-9-]/gi, "").slice(0, 80);
    core = core || makeCore(KB);
    const r = await autoSms(env, core, { type: s.type, data: d, personId: person.id, verified: true }).catch(() => null);
    already.add("auto_" + s.type);
    if (r && r.sent) n++;
  }
  return n;
}
