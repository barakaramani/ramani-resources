// POST /api/desk/dial {person_id}  ·  Staff only (Cloudflare Access).
// The sales desk "Call in SemaCall" button calls this just before it copies the number and opens SemaCall's dialer.
// It logs who is about to call whom (a calls row with channel 'dial'), so when SemaCall's webhook reports the call
// without an agent email, the call and its summary are still credited to the right BDM (functions/api/semacall/webhook.js).
// Returns the number in the form SemaCall's dialer takes (+255...).
import { json, id, staff } from "../../../lib/contact.js";

export async function onRequestPost({ request, env }) {
  const who = await staff(request, env); if (!who) return json({ error: "staff_only" }, 401);
  const b = await request.json().catch(() => ({}));
  const p = await env.DB.prepare("SELECT id, name, phone FROM people WHERE id = ?1").bind(String(b.person_id || "")).first();
  if (!p) return json({ error: "not_found" }, 404);
  if (!p.phone) return json({ error: "no_phone" }, 400);
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO calls (id, person_id, channel, direction, bdm, at, outcome, sms_status) VALUES (?1, ?2, 'dial', 'outbound', ?3, ?4, 'dial_started', 'skipped')")
    .bind(id("c_"), p.id, String(who).toLowerCase(), now).run();
  return json({ ok: true, phone: p.phone, name: p.name || "", by: who, at: now });
}
