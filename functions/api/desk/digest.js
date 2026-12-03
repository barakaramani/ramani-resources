// POST /api/desk/digest  ·  The morning SMS for each BDM, by SMS (Ghala), sent ONLY when there is news:
//   "Ramani: Habari Francis. Leo una: waagizaji 2 wapya, 1 wa kupigiwa tena, 1 aliyejibu SMS. Orodha yako: https://.../sales-desk"
// News = a lead given to them in the last 24 hours, a call back that is due (the last call's next date is today or earlier),
// or an importer whose SMS reply is still waiting for an answer (last 3 days). No news, no SMS: leads still waiting to be
// called stay on the sales desk without a daily reminder. Importer replies also ping the BDM straight away (lib/sms.js).
// Call it from a scheduler every weekday morning with the header x-ramani-secret: DIGEST_SECRET,
// or as a signed in staff member (Cloudflare Access). Add {"dry_run": true} to see the messages without sending.
import { json, staff } from "../../../lib/contact.js";
import { sendSms, smsProvider } from "../../../lib/sms.js";
import { bdms } from "../../../lib/assign.js";

export async function news(env, email, nowMs = Date.now()) {
  const day = new Date(nowMs - 864e5).toISOString(), three = new Date(nowMs - 3 * 864e5).toISOString(), today = new Date(nowMs).toISOString().slice(0, 10);
  const fresh = await env.DB.prepare("SELECT COUNT(*) AS n FROM people WHERE LOWER(owner_bdm) = ?1 AND assigned_at >= ?2 AND opt_out = 0").bind(email, day).first();
  const due = await env.DB.prepare("SELECT COUNT(DISTINCT p.id) AS n FROM people p JOIN calls c ON c.person_id = p.id WHERE LOWER(p.owner_bdm) = ?1 AND p.opt_out = 0 AND p.stage NOT IN ('lost') AND c.channel = 'call' AND c.next_date IS NOT NULL AND c.next_date <> '' AND c.next_date <= ?2 AND c.at = (SELECT MAX(c2.at) FROM calls c2 WHERE c2.person_id = p.id AND c2.channel = 'call')").bind(email, today).first();
  const replies = await env.DB.prepare("SELECT COUNT(DISTINCT p.id) AS n FROM people p JOIN calls c ON c.person_id = p.id WHERE LOWER(p.owner_bdm) = ?1 AND p.opt_out = 0 AND c.channel = 'sms' AND c.direction = 'inbound' AND c.sms_status = 'draft' AND c.at >= ?2").bind(email, three).first();
  return { fresh: (fresh && fresh.n) || 0, callbacks: (due && due.n) || 0, replies: (replies && replies.n) || 0 };
}

export function digestText(b, n, site) {
  const parts = [];
  if (n.fresh) parts.push(n.fresh === 1 ? "mwagizaji 1 mpya" : `waagizaji ${n.fresh} wapya`);
  if (n.callbacks) parts.push(`${n.callbacks} wa kupigiwa tena`);
  if (n.replies) parts.push(`${n.replies} ${n.replies === 1 ? "aliyejibu" : "waliojibu"} SMS`);
  return `Ramani: Habari ${b.name}. Leo una: ${parts.join(", ")}. Orodha yako: ${site}/sales-desk`;
}

export async function onRequestPost({ request, env }) {
  const secretOk = env.DIGEST_SECRET && request.headers.get("x-ramani-secret") === env.DIGEST_SECRET;
  const who = secretOk ? "scheduler" : await staff(request, env);
  if (!who) return json({ error: "unauthorised" }, 401);
  const body = await request.json().catch(() => ({})), dry = body.dry_run === true;
  if (!dry && !smsProvider(env)) return json({ error: "sms_not_set_up" }, 400);
  const site = (env.SITE_URL || "https://ramani-resources.pages.dev").replace(/\/$/, "");
  const now = new Date().toISOString(), out = [];
  for (const b of bdms(env)) {
    const n = await news(env, b.email);
    if (!b.phone) { out.push({ bdm: b.email, ...n, skipped: "no_phone" }); continue; }
    if (!n.fresh && !n.callbacks && !n.replies) { out.push({ bdm: b.email, ...n, skipped: "no_news" }); continue; }
    const text = digestText(b, n, site);
    if (dry) { out.push({ bdm: b.email, ...n, text }); continue; }
    let err = null; try { await sendSms(env, { to: b.phone, text, idempotencyKey: "digest_" + b.email + "_" + now.slice(0, 10) }); } catch (e) { err = String(e.message || e).slice(0, 200); }
    out.push({ bdm: b.email, ...n, sent: !err, error: err || undefined });
  }
  return json({ ok: true, dry_run: dry, by: who, items: out });
}
