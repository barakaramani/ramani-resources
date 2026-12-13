// One SMS layer for Ramani. Ghala sends SMS by default; SemaCall is the fallback.
// Set SMS_PROVIDER to "ghala" or "semacall" to force one. Replies from customers, from either provider, go through handleInboundSms.
import { ghalaReady, ghalaSendSms } from "./ghala.js";
import { sendSms as semacallSendSms } from "./semacall.js";
import { claudeJSON } from "./claude.js";
import { id, phone } from "./contact.js";
import { parseSmsAnswer, applyFacts } from "./profile.js";

export function smsProvider(env) {
  const want = String(env.SMS_PROVIDER || "").toLowerCase();
  if (want === "semacall") return env.SEMACALL_API_BASE && env.SEMACALL_API_KEY ? "semacall" : null;
  if (want === "ghala") return ghalaReady(env) ? "ghala" : null;
  return ghalaReady(env) ? "ghala" : env.SEMACALL_API_BASE && env.SEMACALL_API_KEY ? "semacall" : null;
}

// Sends one SMS that a BDM approved. Never called without a human approval.
export async function sendSms(env, { to, text, idempotencyKey }) {
  const provider = smsProvider(env);
  if (!provider) throw new Error("No SMS provider: set GHALA_SMS_KEY and GHALA_SENDER_ID");
  if (provider === "ghala") return { provider, ...(await ghalaSendSms(env, { to, text, idempotencyKey })) };
  return { provider, result: await semacallSendSms(env, { to, text }) };
}

const SYSTEM = "You update Ramani's CRM from BDM calls and customer SMS. Ramani pays importers' suppliers and they repay as they sell, subject to assessment. Never promise approval or rates in any message. No dashes.";
export const STOP = /^\s*(stop|acha|sitaki|unsubscribe|ondoa)\b/i;

// A customer texted Ramani. STOP, ACHA or SITAKI opts them out of marketing SMS; anything else gets a reply draft for a BDM to approve
// (written by rules; by Claude only when SMS_AI = on).
export async function handleInboundSms(env, { phone: from, text, at, external_id, raw, source }) {
  const ph = phone(from), now = new Date().toISOString();
  let person = ph ? await env.DB.prepare("SELECT * FROM people WHERE phone = ?1").bind(ph).first() : null;
  if (!person && ph) {
    const pid = id("p_");
    await env.DB.prepare("INSERT OR IGNORE INTO people (id, phone, first_type, first_page, first_seen, last_seen) VALUES (?1, ?2, 'sms.received', ?3, ?4, ?4)").bind(pid, ph, source || "sms", now).run();
    person = await env.DB.prepare("SELECT id, name, stage FROM people WHERE phone = ?1").bind(ph).first() || { id: pid, name: "", stage: "lead" };
  }
  // A text from the number proves it is theirs (lib/verify.js). Needs schema_v11.sql; ignored before that.
  if (person && person.id) await env.DB.prepare("UPDATE people SET phone_verified_at = COALESCE(phone_verified_at, ?2) WHERE id = ?1").bind(person.id, now).run().catch(() => {});
  if (external_id) { // providers may send the same event twice
    const seen = await env.DB.prepare("SELECT id FROM calls WHERE external_id = ?1 AND channel = 'sms'").bind(external_id).first();
    if (seen) return { outcome: "duplicate" };
  }
  let out = { outcome: "question", reply: "" };
  // An answer to a profile question we sent (lib/profile.js SMS_Q): "2" or "China" fills the field, no BDM draft needed.
  const answer = person && person.sms_q_field && !STOP.test(text) ? parseSmsAnswer(person.sms_q_field, text) : null;
  if (STOP.test(text)) { out.outcome = "stop"; if (person) await env.DB.prepare("UPDATE people SET opt_out = 1, sms_consent = 0, sms_q_field = NULL WHERE id = ?1").bind(person.id).run().catch(() => env.DB.prepare("UPDATE people SET opt_out = 1 WHERE id = ?1").bind(person.id).run()); }
  else if (answer != null) {
    out.outcome = "profile_answer";
    try { await applyFacts(env, person.id, [{ field: person.sms_q_field, value: answer, source: "sms" }], now); } catch {}
    await env.DB.prepare("UPDATE people SET sms_q_field = NULL, last_seen = ?2 WHERE id = ?1").bind(person.id, now).run().catch(() => {});
  }
  else {
    // The suggested reply is written by rules (lib/callrules.js), no AI call. SMS_AI = on (with ANTHROPIC_API_KEY) lets Claude write it.
    const { smsByRules } = await import("./callrules.js"), { bdmByEmail } = await import("./assign.js");
    const owner = person && person.owner_bdm ? bdmByEmail(env, person.owner_bdm) : null;
    out = smsByRules({ text, first: String((person && person.name) || "").split(" ")[0], bdmName: owner ? owner.name : "" });
    if (String(env.SMS_AI || "").toLowerCase() === "on" && env.ANTHROPIC_API_KEY) {
      try {
        const j = await claudeJSON(env, { system: SYSTEM, smart: false, maxTokens: 300, prompt:
          'A customer sent Ramani this SMS. Return JSON only: {"outcome":"interested|question|not_interested|other","reply_sw":"short friendly Kiswahili reply draft for a BDM to approve, under 300 characters, signed Ramani"}\nSMS: ' + String(text).slice(0, 1000) });
        if (j && j.reply_sw) out = { outcome: j.outcome || out.outcome, reply: j.reply_sw };
      } catch {}
    }
  }
  await env.DB.prepare("INSERT INTO calls (id, person_id, channel, direction, at, transcript, outcome, sms_draft, sms_status, external_id, raw) VALUES (?1, ?2, 'sms', 'inbound', ?3, ?4, ?5, ?6, ?7, ?8, ?9)")
    .bind(id("c_"), person && person.id, at || now, String(text).slice(0, 2000), out.outcome, out.reply || null, out.reply ? "draft" : "skipped", external_id || null, JSON.stringify(raw || {}).slice(0, 8000)).run();
  let pinged = null;
  if (person && ["interested", "question", "other"].includes(out.outcome)) { try { pinged = await pingOwner(env, person.id, text, now); } catch {} }
  return { outcome: out.outcome, pinged };
}

// An importer replied with something a person should answer: tell the owner BDM by SMS straight away, so BDMs only hear
// from us when there is something to do. A reply from someone with no BDM yet gives them one (they asked us something).
// At most one ping an hour per importer; the reply and a suggested answer wait on the sales desk for the BDM to approve.
export async function pingOwner(env, personId, text, now) {
  const { assignAndHandOff, bdmByEmail } = await import("./assign.js");
  const { owner } = await assignAndHandOff(env, personId);
  const b = owner && bdmByEmail(env, owner); if (!b || !b.phone) return null;
  const p = await env.DB.prepare("SELECT id, name, phone, bdm_pinged_at FROM people WHERE id = ?1").bind(personId).first();
  if (!p || (p.bdm_pinged_at && Date.now() - new Date(p.bdm_pinged_at).getTime() < 3600e3)) return null;
  const site = (env.SITE_URL || "https://ramani-resources.pages.dev").replace(/\/$/, "");
  const who = String(p.name || p.phone || "Mteja").split(" ")[0], said = String(text || "").replace(/\s+/g, " ").trim();
  const msg = `Ramani: ${who} (${p.phone || ""}) amejibu SMS: "${said.length > 80 ? said.slice(0, 77) + "..." : said}". Jibu hapa: ${site}/sales-desk`;
  await env.DB.prepare("UPDATE people SET bdm_pinged_at = ?2 WHERE id = ?1").bind(p.id, now).run();
  await sendSms(env, { to: b.phone, text: msg, idempotencyKey: "ping_" + p.id + "_" + now.slice(0, 13) });
  return b.email;
}
