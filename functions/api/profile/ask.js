// POST /api/profile/ask {limit?, dry_run?}  ·  Staff only (Cloudflare Access).
// Sends ONE Kiswahili profile question by SMS (Ghala) to importers who agreed to marketing SMS, answered with a number:
//   "Ramani: Unaagiza bidhaa gani zaidi? Jibu 1 vipodozi, 2 vipuri na matairi, ... Jibu STOP kusitisha."
// Their reply comes back through /api/sms/ghala-events and fills that profile field (lib/sms.js).
// Rules: only people with sms_consent and no STOP, at most one question a week per person, the field they have not told us yet,
// most promising importers first (MQL score). dry_run lists who would get what, without sending.
import { json, id, staff } from "../../../lib/contact.js";
import { sendSms, smsProvider } from "../../../lib/sms.js";
import { SMS_Q, smsQuestion, missing } from "../../../lib/profile.js";

export async function onRequestPost({ request, env }) {
  const who = await staff(request, env); if (!who) return json({ error: "staff_only" }, 401);
  const body = await request.json().catch(() => ({}));
  const limit = Math.max(1, Math.min(200, Number(body.limit) || 50)), dry = body.dry_run === true;
  if (!dry && !smsProvider(env)) return json({ error: "sms_not_set_up" }, 400);
  const since = new Date(Date.now() - 7 * 864e5).toISOString(), now = new Date().toISOString();
  const r = await env.DB.prepare("SELECT * FROM people WHERE phone IS NOT NULL AND opt_out = 0 AND sms_consent = 1 AND profile_score < 10 AND (sms_q_at IS NULL OR sms_q_at < ?1) ORDER BY mql_score DESC, last_seen DESC LIMIT ?2")
    .bind(since, limit).all();
  const sent = [], failed = [];
  for (const p of r.results || []) {
    const field = missing(p).find((k) => SMS_Q[k]); if (!field) continue;
    const text = smsQuestion(field);
    if (dry) { sent.push({ person: p.id, name: p.name || "", field, text }); continue; }
    let res = null, err = null;
    try { res = await sendSms(env, { to: p.phone, text, idempotencyKey: "profile_" + field + "_" + p.id }); } catch (e) { err = String(e.message || e).slice(0, 200); }
    await env.DB.batch([
      env.DB.prepare("UPDATE people SET sms_q_field = ?2, sms_q_at = ?3 WHERE id = ?1").bind(p.id, err ? p.sms_q_field : field, now),
      env.DB.prepare("INSERT INTO calls (id, person_id, channel, direction, bdm, at, transcript, outcome, sms_status, sms_message_id, sms_provider) VALUES (?1, ?2, 'sms', 'outbound', ?3, ?4, ?5, 'profile_question', ?6, ?7, ?8)")
        .bind(id("c_"), p.id, who, now, text, err ? "failed" : "sent", (res && res.id) || null, (res && res.provider) || null),
    ]);
    (err ? failed : sent).push({ person: p.id, field, error: err || undefined });
  }
  return json({ ok: true, dry_run: dry, sent: sent.length, failed: failed.length, items: sent.concat(failed) });
}
