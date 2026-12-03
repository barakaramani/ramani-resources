// Giving each new MQL a BDM, so every lead is on someone's list.
// Setting (Cloudflare variable, not secret): BDMS, one BDM per line or separated by ";":
//   francis@ramani.io | Francis | +255700000000 | parts, cosm
// Email (required, it is the owner key), first name, phone for the morning SMS, and optional product categories they cover.
// A lead whose product matches someone's categories goes to them; otherwise to the BDM with the fewest leads in the last 30 days.

export function bdms(env) {
  return String((env && env.BDMS) || "").split(/[;\n]+/).map((line) => {
    const [email, name, phone, goods] = line.split("|").map((x) => (x || "").trim());
    if (!/^[^@\s]+@[^@\s]+$/.test(email || "")) return null;
    return { email: email.toLowerCase(), name: name || email.split("@")[0], phone: phone || "", goods: (goods || "").split(/[ ,]+/).filter(Boolean) };
  }).filter(Boolean);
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
