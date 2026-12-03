// SemaCall adapter. SemaCall has not published its API, so every field name and path below is a placeholder
// to confirm with SemaCall. Only this file changes when we get their documentation.
// Env: SEMACALL_API_BASE, SEMACALL_API_KEY, SEMACALL_LEAD_PATH (default /leads), SEMACALL_SMS_PATH (default /sms/send),
//      SEMACALL_SENDER (the approved SMS sender name, for example RAMANI).

async function call(env, path, payload) {
  if (!env.SEMACALL_API_BASE || !env.SEMACALL_API_KEY) throw new Error("SemaCall is not configured");
  const r = await fetch(env.SEMACALL_API_BASE.replace(/\/$/, "") + path, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + env.SEMACALL_API_KEY }, // TODO confirm auth style
    body: JSON.stringify(payload),
  });
  const text = await r.text();
  if (!r.ok) throw new Error("SemaCall " + r.status + ": " + text.slice(0, 200));
  try { return JSON.parse(text); } catch { return { ok: true, raw: text.slice(0, 200) }; }
}

// Put an MQL in a BDM's queue, with the call brief as the note.
export function pushLead(env, { person, brief, score, owner, agent, tags }) {
  const body = { // TODO confirm field names with SemaCall
    name: person.name || "", phone: person.phone, email: person.email || "", company: person.business || "", source: "Ramani website",
    score, owner, note: brief, external_id: person.id, tags: tags || [],
  };
  if (agent) body.agent = agent;
  if (env.SEMACALL_CAMPAIGN_ID) body.campaign_id = env.SEMACALL_CAMPAIGN_ID;
  return call(env, env.SEMACALL_LEAD_PATH || "/leads", body);
}

// Automatic push is off until SemaCall gives us a contacts API: set SEMACALL_PUSH = on with SEMACALL_API_BASE and SEMACALL_API_KEY.
// Until then BDMs load leads with the "SemaCall import file" on the sales desk (GET /api/desk/export?format=semacall).
export function semacallPushOn(env) { return String(env.SEMACALL_PUSH || "").toLowerCase() === "on" && !!(env.SEMACALL_API_BASE && env.SEMACALL_API_KEY); }

// Short note for SemaCall's contact card, from what we know (no AI call, so it is instant and free).
export function contactNote(person, labels) {
  const bits = [];
  for (const [k, v] of Object.entries(labels || {})) if (v) bits.push(k + ": " + v);
  return ("Ramani lead, MQL score " + (person.mql_score || 0) + ". " + bits.join(". ")).slice(0, 900);
}

export function contactTags(person) {
  return ["ramani", person.stage, person.goods, person.city, person.origin].filter(Boolean).map((t) => String(t).toLowerCase().replace(/\s+/g, "_"));
}

// Push one person to SemaCall under their BDM and record the result on the person.
export async function pushPerson(env, person, bdm) {
  const { describe } = await import("./profile.js");
  const now = new Date().toISOString();
  if (!person.phone) { await mark(env, person.id, "failed", now, "no phone"); return "failed"; }
  try {
    await pushLead(env, { person, brief: contactNote(person, describe(person)), score: person.mql_score || 0, owner: bdm ? bdm.email : person.owner_bdm, agent: bdm && bdm.agent, tags: contactTags(person) });
    await mark(env, person.id, "pushed", now, null); return "pushed";
  } catch (e) { await mark(env, person.id, "failed", now, String(e.message || e).slice(0, 300)); return "failed"; }
}

function mark(env, id, status, at, err) {
  return env.DB.prepare("UPDATE people SET semacall_status = ?2, semacall_at = ?3, semacall_error = ?4 WHERE id = ?1").bind(id, status, at, err).run().catch(() => {});
}

// Send an SMS a BDM has approved. Never called without a human approval.
export function sendSms(env, { to, text }) {
  return call(env, env.SEMACALL_SMS_PATH || "/sms/send", { to, message: text, sender: env.SEMACALL_SENDER || "RAMANI" }); // TODO confirm
}

// Turn whatever SemaCall posts to our webhook into one shape.
// SemaCall's webhook events (Settings > Developers > Webhooks): call.started, call.answered, call.ended, call.recording.ready,
// call.transcript.ready, campaign.target.called, ticket.created, ticket.updated and ping. Field names inside each event are read
// loosely (top level or under "data") until we see real payloads; only this function changes when we do.
export function normalise(p0) {
  const p = p0 && p0.data && typeof p0.data === "object" && !Array.isArray(p0.data) ? Object.assign({}, p0, p0.data) : (p0 || {});
  const kind = String(p0.event || p0.type || p0.event_type || p.event || "").toLowerCase();
  const isSms = /sms|message/.test(kind);
  const type = isSms ? "sms.received"
    : kind === "call.transcript.ready" ? "call.transcript"
    : kind === "call.recording.ready" ? "call.recording"
    : (kind === "call.ended" || kind === "campaign.target.called" || kind === "call.completed") ? "call.completed"
    : /call/.test(kind) ? "call.progress" : kind || "unknown";
  return {
    type,
    phone: p.customer_number || (p.customer && p.customer.phone) || (/out/i.test(p.direction || "") ? p.to || p.callee : p.from || p.caller) || p.phone || "",
    bdm: String(p.agent_email || (p.agent && typeof p.agent === "object" ? p.agent.email || p.agent.name : p.agent) || (p.agent_info && p.agent_info.email) || p.user || ""),
    direction: p.direction || (isSms ? "inbound" : ""),
    duration: +p.duration || +p.billsec || 0,
    recording_url: p.recording_url || p.recording || "",
    transcript: typeof p.transcript === "string" ? p.transcript : (p.transcript && p.transcript.text) || p.transcription || p.text_transcript || "",
    summary: p.summary || (p.transcript && p.transcript.summary) || "",
    notes: p.notes || p.disposition_note || "",
    disposition: p.disposition || p.outcome || "",
    text: p.text || p.message || p.body || "",
    external_id: String(p.call_id || (p.call && p.call.id) || p.id || p.message_id || ""),
    at: p.timestamp || p.created_at || new Date().toISOString(),
  };
}
