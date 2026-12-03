// GET /api/semacall/lookup?phone=+2557...  ·  For SemaCall's "Customer pipeline": on an incoming call SemaCall asks who is calling,
// and the BDM sees the importer before answering. Protected by the shared secret (x-ramani-secret header or ?secret=),
// SEMACALL_LOOKUP_SECRET, or SEMACALL_WEBHOOK_SECRET when that is not set. Returns only what a BDM needs on the call:
// name, business, stage, owner, the profile in plain words, the last call and a one line opener. No email, no form data.
// The response shape is a first guess: once SemaCall shows the format Customer pipeline expects, only this file changes.
import { json, phone } from "../../../lib/contact.js";
import { describe, missing, LABELS } from "../../../lib/profile.js";

export async function onRequestGet({ request, env }) {
  const want = env.SEMACALL_LOOKUP_SECRET || env.SEMACALL_WEBHOOK_SECRET, url = new URL(request.url);
  const got = request.headers.get("x-ramani-secret") || url.searchParams.get("secret");
  if (!want || got !== want) return json({ error: "unauthorised" }, 401);
  const ph = phone(url.searchParams.get("phone") || url.searchParams.get("caller") || url.searchParams.get("from"));
  if (!ph) return json({ found: false, error: "bad_phone" }, 400);
  const p = await env.DB.prepare("SELECT * FROM people WHERE phone = ?1").bind(ph).first();
  if (!p) return json({ found: false, phone: ph });
  const c = await env.DB.prepare("SELECT at, summary, outcome, next_step FROM calls WHERE person_id = ?1 AND channel = 'call' ORDER BY at DESC LIMIT 1").bind(p.id).first();
  const prof = describe(p), first = String(p.name || "").split(" ")[0];
  const bits = [prof[LABELS.goods], prof[LABELS.origin] ? "from " + prof[LABELS.origin] : "", prof[LABELS.city] ? "in " + prof[LABELS.city] : ""].filter(Boolean).join(" ");
  return json({ found: true, id: p.id, name: p.name || "", business: p.business || "", stage: p.stage, owner: p.owner_bdm || "", score: p.mql_score, profile_score: p.profile_score || 0,
    profile: prof, unknown: missing(p).map((k) => LABELS[k]), last_call: c || null,
    headline: [first || "Unknown caller", bits, "stage " + p.stage, p.owner_bdm ? "owner " + p.owner_bdm.split("@")[0] : ""].filter(Boolean).join(", "),
    opener_sw: first ? `Habari ${first}, karibu Ramani.` : "Habari, karibu Ramani." });
}
