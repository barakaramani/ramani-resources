// GET  /api/desk?owner=me|all|<email>&stage=MQL&q=&limit=  ·  Staff only (Cloudflare Access).
//      The BDM list: one row per importer with MQL score, profile score, the profile in plain words, what is still unknown,
//      the last call, the last Uliza questions, an SMS reply waiting for an answer, and whether the lead is in SemaCall. "owner=me" (the default) is the signed in BDM's own list.
// GET  /api/desk?view=routes  ·  What importers buy and where from (for management): counts by product and origin.
// POST /api/desk {person_id, owner}  ·  Give a lead to another BDM (owner = an email from BDMS, or "" to unassign).
import { json, staff } from "../../../lib/contact.js";
import { describe, missing, GOODS, LABELS } from "../../../lib/profile.js";
import { bdms } from "../../../lib/assign.js";

export async function onRequestGet({ request, env }) {
  const who = await staff(request, env); if (!who) return json({ error: "staff_only" }, 401);
  const u = new URL(request.url), view = u.searchParams.get("view");
  if (view === "routes") {
    const r = await env.DB.prepare("SELECT goods, origin, COUNT(*) AS importers, SUM(CASE WHEN stage <> 'lead' THEN 1 ELSE 0 END) AS qualified, ROUND(AVG(order_value_usd)) AS avg_order_usd FROM people WHERE goods IS NOT NULL OR origin IS NOT NULL GROUP BY goods, origin ORDER BY importers DESC LIMIT 100").all();
    const t = await env.DB.prepare("SELECT COUNT(*) AS people, SUM(CASE WHEN profile_score > 0 THEN 1 ELSE 0 END) AS with_profile, ROUND(AVG(profile_score), 1) AS avg_profile FROM people").first();
    return json({ ok: true, totals: t, routes: (r.results || []).map((x) => ({ product: GOODS[x.goods] || x.goods || "Unknown", origin: x.origin || "Unknown", importers: x.importers, qualified: x.qualified, avg_order_usd: x.avg_order_usd })) });
  }
  let owner = (u.searchParams.get("owner") || "me").toLowerCase();
  if (owner === "me") owner = String(who).toLowerCase();
  const stage = u.searchParams.get("stage") || "", q = (u.searchParams.get("q") || "").trim().slice(0, 60);
  const limit = Math.max(1, Math.min(300, Number(u.searchParams.get("limit")) || 100));
  const where = [], args = [];
  if (owner !== "all") { args.push(owner); where.push("LOWER(owner_bdm) = ?" + args.length); }
  if (stage) { args.push(stage); where.push("stage = ?" + args.length); }
  if (q) { args.push("%" + q + "%"); where.push("(name LIKE ?" + args.length + " OR phone LIKE ?" + args.length + " OR business LIKE ?" + args.length + ")"); }
  args.push(limit);
  const r = await env.DB.prepare("SELECT * FROM people" + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY (stage = 'MQL') DESC, mql_score DESC, last_seen DESC LIMIT ?" + args.length).bind(...args).all();
  const list = r.results || [], ids = list.map((p) => p.id);
  const lastCall = {}, asked = {}, waiting = {};
  if (ids.length) {
    const marks = ids.map((_, i) => "?" + (i + 1)).join(",");
    const c = await env.DB.prepare("SELECT person_id, at, channel, summary, outcome, next_step, next_date FROM calls WHERE person_id IN (" + marks + ") AND (channel = 'call' OR outcome = 'profile_answer') ORDER BY at DESC").bind(...ids).all();
    for (const x of c.results || []) if (!lastCall[x.person_id] && x.channel === "call") lastCall[x.person_id] = x;
    const qs = await env.DB.prepare("SELECT person_id, asked_at, question, topic FROM questions WHERE person_id IN (" + marks + ") ORDER BY asked_at DESC").bind(...ids).all().catch(() => ({ results: [] }));
    // An importer's SMS reply still waiting for the BDM to approve the suggested answer (schema_v10 index; works without it).
    const w = await env.DB.prepare("SELECT id, person_id, at, transcript, sms_draft FROM calls WHERE person_id IN (" + marks + ") AND channel = 'sms' AND direction = 'inbound' AND sms_status = 'draft' ORDER BY at DESC").bind(...ids).all().catch(() => ({ results: [] }));
    for (const x of w.results || []) if (!waiting[x.person_id]) waiting[x.person_id] = { call_id: x.id, at: x.at, text: x.transcript || "", draft: x.sms_draft || "" };
    for (const x of qs.results || []) { (asked[x.person_id] = asked[x.person_id] || []); if (asked[x.person_id].length < 3) asked[x.person_id].push({ at: x.asked_at, question: x.question, topic: x.topic }); }
  }
  return json({ ok: true, me: who, owner, bdms: bdms(env).map((b) => ({ email: b.email, name: b.name })), labels: LABELS,
    people: list.map((p) => ({ id: p.id, name: p.name || "", phone: p.phone || "", email: p.email || "", stage: p.stage, mql_score: p.mql_score, profile_score: p.profile_score || 0,
      owner: p.owner_bdm || "", last_seen: p.last_seen, opted_out: !!p.opt_out, verified: !!p.phone_verified_at, profile: describe(p), unknown: missing(p).map((k) => LABELS[k]),
      last_call: lastCall[p.id] || null, uliza: asked[p.id] || [], reply: waiting[p.id] || null, semacall: p.semacall_status || "" })) });
}

export async function onRequestPost({ request, env }) {
  const who = await staff(request, env); if (!who) return json({ error: "staff_only" }, 401);
  const b = await request.json().catch(() => ({}));
  const owner = String(b.owner || "").toLowerCase(), team = bdms(env).map((x) => x.email);
  if (owner && team.length && !team.includes(owner)) return json({ error: "unknown_bdm" }, 400);
  const r = await env.DB.prepare("UPDATE people SET owner_bdm = ?2, assigned_at = ?3 WHERE id = ?1").bind(String(b.person_id || ""), owner || null, new Date().toISOString()).run();
  return r.meta.changes ? json({ ok: true, owner: owner || null, by: who }) : json({ error: "not_found" }, 404);
}
