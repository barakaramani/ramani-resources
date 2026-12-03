// POST /api/desk/digest  ·  The morning list for each BDM, by SMS (Ghala):
//   "Ramani: Habari Francis, una waagizaji 5 wa kupiga leo (2 wapya). Orodha yako: https://.../sales-desk"
// Counts the importers a BDM owns (stage MQL or SQL) with no call in the last 7 days. Uses the BDMS setting (lib/assign.js).
// Call it from a scheduler every weekday morning with the header x-ramani-secret: DIGEST_SECRET,
// or as a signed in staff member (Cloudflare Access). Add {"dry_run": true} to see the messages without sending.
import { json, id, staff } from "../../../lib/contact.js";
import { sendSms, smsProvider } from "../../../lib/sms.js";
import { bdms } from "../../../lib/assign.js";

export async function onRequestPost({ request, env }) {
  const secretOk = env.DIGEST_SECRET && request.headers.get("x-ramani-secret") === env.DIGEST_SECRET;
  const who = secretOk ? "scheduler" : await staff(request, env);
  if (!who) return json({ error: "unauthorised" }, 401);
  const body = await request.json().catch(() => ({})), dry = body.dry_run === true;
  if (!dry && !smsProvider(env)) return json({ error: "sms_not_set_up" }, 400);
  const site = (env.SITE_URL || "https://ramani-resources.pages.dev").replace(/\/$/, "");
  const week = new Date(Date.now() - 7 * 864e5).toISOString(), day = new Date(Date.now() - 864e5).toISOString(), now = new Date().toISOString();
  const out = [];
  for (const b of bdms(env)) {
    const c = await env.DB.prepare("SELECT COUNT(*) AS due, SUM(CASE WHEN assigned_at >= ?2 THEN 1 ELSE 0 END) AS fresh FROM people p WHERE LOWER(owner_bdm) = ?1 AND stage IN ('MQL','SQL') AND opt_out = 0 AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.person_id = p.id AND c.channel = 'call' AND c.at >= ?3)")
      .bind(b.email, day, week).first();
    const due = (c && c.due) || 0, fresh = (c && c.fresh) || 0;
    if (!due || !b.phone) { out.push({ bdm: b.email, due, skipped: !b.phone ? "no_phone" : "nothing_due" }); continue; }
    const text = `Ramani: Habari ${b.name}, una waagizaji ${due} wa kupiga leo${fresh ? ` (${fresh} wapya)` : ""}. Orodha yako: ${site}/sales-desk`;
    if (dry) { out.push({ bdm: b.email, due, fresh, text }); continue; }
    let err = null; try { await sendSms(env, { to: b.phone, text, idempotencyKey: "digest_" + b.email + "_" + now.slice(0, 10) }); } catch (e) { err = String(e.message || e).slice(0, 200); }
    out.push({ bdm: b.email, due, fresh, sent: !err, error: err || undefined });
  }
  return json({ ok: true, dry_run: dry, by: who, items: out });
}
