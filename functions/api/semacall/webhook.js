// POST /api/semacall/webhook  ·  SemaCall tells us about calls (and SMS, if SemaCall ever sends them).
// In SemaCall: Settings > Developers > Webhooks > Add endpoint, URL https://<site>/api/semacall/webhook?secret=<SEMACALL_WEBHOOK_SECRET>,
// events call.ended, call.recording.ready, call.transcript.ready and campaign.target.called.
// The secret can also come as the x-ramani-secret header.
// Every call lands on the person's record. When there is a transcript (or SemaCall's own AI summary), the CRM update is written:
// summary, outcome, stage, next step and date, concerns, a Kiswahili SMS draft for the BDM to approve, and new profile facts.
// By default this is done by rules (lib/callrules.js), with no AI call: SemaCall's summary is used as the summary when it sends one.
// Set CALL_AI = on (with ANTHROPIC_API_KEY) to have Claude write it instead; the rules are used if that call fails.
// A call nobody answered (short, or SemaCall says no answer) gets a "no answer" update and an SMS draft straight away.
import { claudeJSON } from "../../../lib/claude.js";
import { normalise } from "../../../lib/semacall.js";
import { json, id, phone } from "../../../lib/contact.js";
import { handleInboundSms } from "../../../lib/sms.js";
import { applyFacts, clean, describe } from "../../../lib/profile.js";
import { callByRules, outcomeOf } from "../../../lib/callrules.js";
import { bdmByEmail } from "../../../lib/assign.js";

const SYSTEM = "You update Ramani's CRM from BDM calls and customer SMS. Ramani pays importers' suppliers and they repay as they sell, subject to assessment. Never promise approval or rates in any message. No dashes.";
const PROFILE_KEYS = ["goods", "origin", "frequency", "order_value_usd", "next_order", "city", "business", "years_trading", "pay_method", "clearing_agent", "pain"];

export async function summariseCall(env, { words, first, duration, known, now }) {
  return claudeJSON(env, { system: SYSTEM, smart: true, prompt:
    'Turn this Ramani call into a CRM update. Return JSON only: {"summary":"2 sentences","outcome":"interested|call_back|not_now|not_a_fit|no_answer","stage":"MQL|SQL|application|lost","next_step":"short","next_date":"YYYY-MM-DD or empty",' +
    '"objections":["..."],"sms_sw":"friendly Kiswahili follow up SMS from the BDM, under 300 characters, signed Ramani",' +
    '"profile":{"goods":"main product","origin":"country they buy from","frequency":"how often they import","order_value_usd":"typical order in USD as a number, or TZS with the word TZS","next_order":"YYYY-MM-DD, or this_month, 1_3_months, later, not_sure",' +
    '"city":"","business":"business name","years_trading":"under_1, 1_3 or 3_plus","pay_method":"bank, agent, mobile, platform or cash","clearing_agent":"name of their clearing agent","pain":"cash, payment, suppliers, fx, clearing, permits, transport, selling or shipping"}}\n' +
    "Fill a profile field ONLY when the customer clearly said it on this call; otherwise use an empty string. Never guess.\n" +
    "Today is " + now.slice(0, 10) + ". Customer first name: " + first + ". Call length: " + duration + " seconds.\nWhat we already know: " + JSON.stringify(known) + "\nTranscript or notes:\n" + words.slice(0, 12000) });
}

export function profileFacts(profile) {
  const out = [];
  for (const k of PROFILE_KEYS) { const v = profile && profile[k]; if (v == null || v === "") continue; const c = clean(k, v); if (c != null) out.push({ field: k, value: c, source: "call" }); }
  return out;
}

export async function onRequestPost({ request, env }) {
  const url = new URL(request.url);
  const secret = request.headers.get("x-ramani-secret") || url.searchParams.get("secret");
  if (!env.SEMACALL_WEBHOOK_SECRET || secret !== env.SEMACALL_WEBHOOK_SECRET) return json({ error: "unauthorised" }, 401);
  const raw = await request.json().catch(() => null); if (!raw) return json({ error: "bad_json" }, 400);
  const e = normalise(raw), ph = phone(e.phone), now = new Date().toISOString();
  if (e.type === "ping") return json({ ok: true, pong: true });

  if (e.type === "sms.received") { // same handling as Ghala replies
    const r = await handleInboundSms(env, { phone: e.phone, text: e.text, at: e.at, external_id: e.external_id, raw, source: "semacall" });
    return json({ ok: true, outcome: r.outcome });
  }
  if (!["call.completed", "call.transcript", "call.recording"].includes(e.type)) return json({ ok: true, ignored: e.type });

  // Find the person by phone, or add them (someone called Ramani first).
  let person = ph ? await env.DB.prepare("SELECT * FROM people WHERE phone = ?1").bind(ph).first() : null;
  if (!person && ph) {
    const pid = id("p_");
    await env.DB.prepare("INSERT OR IGNORE INTO people (id, phone, first_type, first_page, first_seen, last_seen) VALUES (?1, ?2, ?3, 'semacall', ?4, ?4)").bind(pid, ph, e.type, now).run();
    person = await env.DB.prepare("SELECT * FROM people WHERE phone = ?1").bind(ph).first();
  }
  const first = String((person && person.name) || "").split(" ")[0];
  // Who made the call: SemaCall's agent, or else the BDM who pressed "Call in SemaCall" on the sales desk in the last 3 hours.
  let bdm = e.bdm || null;
  if (!bdm && person) {
    const d = await env.DB.prepare("SELECT bdm FROM calls WHERE person_id = ?1 AND channel = 'dial' AND at >= ?2 ORDER BY at DESC LIMIT 1").bind(person.id, new Date(Date.now() - 3 * 3600e3).toISOString()).first().catch(() => null);
    if (d && d.bdm) bdm = d.bdm;
  }

  // One row per call: call.ended, the recording and the transcript arrive separately and are matched by SemaCall's call id.
  const existing = e.external_id ? await env.DB.prepare("SELECT id, transcript, summary FROM calls WHERE external_id = ?1 AND channel = 'call'").bind(e.external_id).first() : null;
  const callId = existing ? existing.id : id("c_");
  if (!existing) {
    await env.DB.prepare("INSERT INTO calls (id, person_id, channel, direction, bdm, at, duration, recording_url, outcome, sms_status, external_id, raw) VALUES (?1, ?2, 'call', ?3, ?4, ?5, ?6, ?7, ?8, 'skipped', ?9, ?10)")
      .bind(callId, person && person.id, e.direction || null, bdm, e.at, e.duration || null, e.recording_url || null, e.disposition || null, e.external_id || null, JSON.stringify(raw).slice(0, 8000)).run();
  } else {
    await env.DB.prepare("UPDATE calls SET duration = COALESCE(?2, duration), recording_url = COALESCE(?3, recording_url), bdm = COALESCE(bdm, ?4), outcome = COALESCE(outcome, ?5) WHERE id = ?1")
      .bind(callId, e.duration || null, e.recording_url || null, bdm, e.disposition || null).run();
  }

  const words = [e.summary ? "SemaCall summary: " + e.summary : "", e.transcript || "", e.notes || ""].filter(Boolean).join("\n").trim();
  const unanswered = !words && e.type === "call.completed" && !(existing && existing.summary) && outcomeOf({ text: "", disposition: e.disposition, duration: e.duration, hasTranscript: false }) === "no_answer";
  if (!unanswered && (!words || (existing && existing.summary && !e.transcript))) return json({ ok: true, call: callId, summarised: false, needs_transcript: !words && !!e.recording_url });

  const b = bdmByEmail(env, bdm || (person && person.owner_bdm)), bdmName = b ? b.name : "";
  const rules = callByRules({ semaSummary: e.summary, transcript: e.transcript, notes: e.notes, disposition: e.disposition, duration: e.duration, first, bdmName, known: person, now });
  let s = Object.assign({ profile: {} }, rules), by = "rules";
  if (words && String(env.CALL_AI || "").toLowerCase() === "on" && env.ANTHROPIC_API_KEY) {
    try { const ai = await summariseCall(env, { words, first, duration: e.duration, known: person ? describe(person) : {}, now }); if (ai && ai.summary) { s = Object.assign({}, rules, ai, { facts: null }); by = "ai"; } } catch {}
  }
  await env.DB.prepare("UPDATE calls SET transcript = ?2, summary = ?3, outcome = COALESCE(?4, outcome), next_step = ?5, next_date = ?6, objections = ?7, sms_draft = ?8, sms_status = ?9 WHERE id = ?1")
    .bind(callId, words.slice(0, 20000), s.summary, s.outcome, s.next_step, s.next_date || null, JSON.stringify(s.objections || []), s.sms_sw, s.sms_sw ? "draft" : "skipped").run();
  let profile = null;
  if (person) {
    try { profile = await applyFacts(env, person.id, s.facts || profileFacts(s.profile), now); } catch {}
    // Stages only move forward (lead, MQL, SQL, application), except "lost", which a call can always set.
    const RANK = { lead: 0, MQL: 1, SQL: 2, application: 3, customer: 4 };
    const fwd = s.stage === "lost" || (s.stage in RANK && RANK[s.stage] > (RANK[person.stage] ?? 0));
    if (s.stage && fwd) await env.DB.prepare("UPDATE people SET stage = ?2, owner_bdm = COALESCE(owner_bdm, ?3), last_seen = ?4 WHERE id = ?1").bind(person.id, s.stage, bdm, now).run();
    else await env.DB.prepare("UPDATE people SET owner_bdm = COALESCE(owner_bdm, ?2), last_seen = ?3 WHERE id = ?1").bind(person.id, bdm, now).run();
  }
  return json({ ok: true, call: callId, summarised: true, by, outcome: s.outcome, profile_fields_added: profile ? profile.changed : 0 });
}
