// POST /api/semacall/push-pending {limit?, dry_run?}  ·  Staff (Cloudflare Access) or the scheduler (x-ramani-secret: DIGEST_SECRET).
// Puts assigned leads that are not in SemaCall yet (never pushed, or a push that failed) into SemaCall under their BDM.
// New MQLs are pushed the moment they are assigned (lib/assign.js); this catches failures and leads assigned before the push was on.
// Needs SEMACALL_PUSH = on, SEMACALL_API_BASE and SEMACALL_API_KEY (see docs/BACKEND.md).
import { json, staff } from "../../../lib/contact.js";
import { pushPerson, semacallPushOn } from "../../../lib/semacall.js";
import { bdmByEmail } from "../../../lib/assign.js";

export async function onRequestPost({ request, env }) {
  const secretOk = env.DIGEST_SECRET && request.headers.get("x-ramani-secret") === env.DIGEST_SECRET;
  const who = secretOk ? "scheduler" : await staff(request, env);
  if (!who) return json({ error: "unauthorised" }, 401);
  const body = await request.json().catch(() => ({})), dry = body.dry_run === true;
  const limit = Math.max(1, Math.min(100, Number(body.limit) || 50));
  if (!dry && !semacallPushOn(env)) return json({ error: "semacall_push_off", hint: "Set SEMACALL_PUSH = on with SEMACALL_API_BASE and SEMACALL_API_KEY, or use the SemaCall import file on the sales desk." }, 400);
  const r = await env.DB.prepare("SELECT * FROM people WHERE owner_bdm IS NOT NULL AND phone IS NOT NULL AND opt_out = 0 AND stage IN ('MQL','SQL','application') AND (semacall_status IS NULL OR semacall_status = 'failed') ORDER BY mql_score DESC LIMIT ?1").bind(limit).all();
  const items = [];
  for (const p of r.results || []) {
    if (dry) { items.push({ person: p.id, name: p.name || "", owner: p.owner_bdm }); continue; }
    items.push({ person: p.id, owner: p.owner_bdm, result: await pushPerson(env, p, bdmByEmail(env, p.owner_bdm)) });
  }
  return json({ ok: true, dry_run: dry, by: who, count: items.length, pushed: items.filter((x) => x.result === "pushed").length, items });
}
