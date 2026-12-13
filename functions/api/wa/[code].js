// Cloudflare Pages Function: GET /api/wa/<code>
// "Get it on WhatsApp": a tool page saves the visitor's result (or the download they chose) through /api/lead, as a
// result_export with channel "whatsapp" and a short code such as R-K7Q2M, then opens WhatsApp with that code typed in a message to Ramani's number. When the message arrives,
// the ramani-leads Worker asks here what the code was for and replies on WhatsApp with it.
// Only the Worker may ask: header x-ramani-secret must equal TRACKER_KEY (the same key the site already uses to send
// signups to the MQL Tracker; WA_LOOKUP_KEY, if set, is used instead). Codes last 14 days.
// Binding needed: D1 database bound as DB.

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const CODE = /^R-[A-HJ-NP-Z2-9]{5}$/;
const DAYS = 14;

function same(a, b) {
  a = String(a || ""); b = String(b || "");
  if (!a || a.length !== b.length) return false;
  let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
const short = (v, n) => String(v == null ? "" : v).replace(/\s+\n/g, "\n").trim().slice(0, n);

export async function onRequestGet({ request, env, params }) {
  const key = env.WA_LOOKUP_KEY || env.TRACKER_KEY;
  if (!key || !same(request.headers.get("x-ramani-secret"), key)) return json({ ok: false, error: "unauthorised" }, 401);
  const code = String(params.code || "").toUpperCase();
  if (!CODE.test(code)) return json({ ok: false, error: "bad_code" }, 400);
  const since = new Date(Date.now() - DAYS * 864e5).toISOString();
  const row = await env.DB.prepare(
    "SELECT s.type, s.page, s.data, s.received_at, p.name, p.phone FROM submissions s JOIN people p ON p.id = s.person_id " +
    "WHERE s.type = 'result_export' AND s.received_at >= ?2 AND json_extract(s.data, '$.data.code') = ?1 " +
    "ORDER BY s.received_at DESC LIMIT 1").bind(code, since).first();
  if (!row) return json({ ok: false, error: "not_found" }, 404);
  let b = {}; try { b = JSON.parse(row.data) || {}; } catch {}
  const d = b.data || {};
  const site = String(env.SITE_URL || new URL(request.url).origin).replace(/\/+$/, "");
  const page = String(row.page || "").replace(/\.html$/, "").replace(/[^a-z0-9-]/gi, "");
  const item = String(d.item || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 60);
  const dl = d.kind === "download";
  const out = {
    ok: true, code, kind: dl ? "download" : "result",
    tool: short(d.tool || d.title, 80), summary: dl ? "" : short(d.summary, 1500),
    item, title: short(d.title, 80),
    url: dl ? `${site}/downloadables?get=${encodeURIComponent(item)}&c=${code}` : `${site}/${page || "tools"}`,
    language: d.language === "sw" ? "sw" : "en",
    name: short(d.name || row.name, 80), business: short(d.business || d.company, 120), phone: row.phone || "", page,
    at: row.received_at,
  };
  return json(out);
}

export const onRequest = () => json({ ok: false, error: "method_not_allowed" }, 405);
