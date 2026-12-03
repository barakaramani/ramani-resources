// Giving each new MQL a BDM, so every lead is on someone's list, and handing it to SemaCall.
// Setting (Cloudflare variable, not secret): BDMS, one BDM per line or separated by ";":
//   francis@ramani.io | Francis | +255700000000 | parts, cosm | 1234
// Email (required, it is the owner key), first name, phone for the BDM SMS, optional product categories they cover,
// and optional SemaCall agent id (or the email they sign in to SemaCall with) so pushed contacts land with them.
// A lead whose product matches someone's categories goes to them; otherwise to the BDM with the fewest leads in the last 30 days.
import { pushPerson, semacallPushOn } from "./semacall.js";

export function bdms(env) {
  return String((env && env.BDMS) || "").split(/[;\n]+/).map((line) => {
    const [email, name, phone, goods, agent] = line.split("|").map((x) => (x || "").trim());
    if (!/^[^@\s]+@[^@\s]+$/.test(email || "")) return null;
    return { email: email.toLowerCase(), name: name || email.split("@")[0], phone: phone || "", goods: (goods || "").split(/[ ,]+/).filter(Boolean), agent: agent || "" };
  }).filter(Boolean);
}

export function bdmByEmail(env, email) {
  const e = String(email || "").toLowerCase();
  return bdms(env).find((b) => b.email === e) || null;
}

// Sets owner_bdm when the person has none. Returns the owner email, or null when no BDMS are set.
export async function assignOwner(env, personId) {
  const team = bdms(env); if (!team.length) return null;
  const p = await env.DB.prepare("SELECT owner_bdm, goods FROM people WHERE id = ?1").bind(personId).first();
  if (!p) return null;
  if (p.owner_bdm) return p.owner_bdm;
  let pool = team.filter((b) => p.goods && b.goods.includes(p.goods));
  if (!pool.length) pool = team;
  let pick = pool[0];
  if (pool.length > 1) {
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    const r = await env.DB.prepare("SELECT owner_bdm, COUNT(*) AS n FROM people WHERE assigned_at >= ?1 GROUP BY owner_bdm").bind(since).all();
    const load = {}; for (const x of r.results || []) load[String(x.owner_bdm || "").toLowerCase()] = x.n;
    pick = pool.slice().sort((a, b) => (load[a.email] || 0) - (load[b.email] || 0))[0];
  }
  const now = new Date().toISOString();
  await env.DB.prepare("UPDATE people SET owner_bdm = ?2, assigned_at = ?3 WHERE id = ?1 AND owner_bdm IS NULL").bind(personId, pick.email, now).run();
  return pick.email;
}

// Assign, then put the contact in SemaCall under that BDM (when SEMACALL_PUSH is on). Never throws: a failed push is saved
// on the person (semacall_status = failed) and retried by POST /api/semacall/push-pending.
export async function assignAndHandOff(env, personId) {
  const owner = await assignOwner(env, personId);
  if (!owner || !semacallPushOn(env)) return { owner, semacall: null };
  try {
    const p = await env.DB.prepare("SELECT * FROM people WHERE id = ?1").bind(personId).first();
    if (!p || p.semacall_status === "pushed") return { owner, semacall: p ? p.semacall_status : null };
    return { owner, semacall: await pushPerson(env, p, bdmByEmail(env, owner)) };
  } catch { return { owner, semacall: "failed" }; }
}
