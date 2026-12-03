// GET /api/brief?person=ID  ·  Staff only (Cloudflare Access). MQL score plus a call brief for the BDM.
// The brief is written from rules (lib/brief.js): instant, free, no AI key needed. Set BRIEF_AI = on (with ANTHROPIC_API_KEY)
// to have Claude write it instead; if that call fails, the rules brief is used.
import { KB } from "../../lib/kb.js";
import { makeCore } from "../../lib/core.js";
import { claude } from "../../lib/claude.js";
import { json, staff, activity } from "../../lib/contact.js";
import { describe, missing, LABELS } from "../../lib/profile.js";
import { ruleBrief } from "../../lib/brief.js";
import { bdmByEmail } from "../../lib/assign.js";

const core = makeCore(KB);
export const SYSTEM = "You prepare short call briefs for Ramani BDMs (sales) in Dar es Salaam. Ramani pays importers' suppliers and they repay as they sell, subject to assessment. Never promise approval or rates. No dashes.";

export async function makeBrief(env, personId, caller) {
  const full = await env.DB.prepare("SELECT * FROM people WHERE id = ?1").bind(personId).first();
  if (!full) return null;
  const person = { id: full.id, name: full.name, phone: full.phone, email: full.email, stage: full.stage, owner_bdm: full.owner_bdm, referred: full.referred };
  const profile = describe(full), unknown = missing(full).map((k) => LABELS[k]);
  const asked = await env.DB.prepare("SELECT question, topic FROM questions WHERE person_id = ?1 ORDER BY asked_at DESC LIMIT 5").bind(personId).all().catch(() => ({ results: [] }));
  const acts = await activity(env, personId);
  const m = core.mqlScore(acts);
  await env.DB.prepare("UPDATE people SET mql_score = ?2, stage = CASE WHEN stage = 'lead' AND ?3 = 1 THEN 'MQL' ELSE stage END WHERE id = ?1").bind(personId, m.score, m.mql ? 1 : 0).run();
  const calls = await env.DB.prepare("SELECT at, channel, direction, transcript, summary, outcome, next_step FROM calls WHERE person_id = ?1 AND channel IN ('call','sms') ORDER BY at DESC LIMIT 6").bind(personId).all();
  const b = caller && bdmByEmail(env, caller), bdm = b ? b.name : (caller ? String(caller).split("@")[0].replace(/^./, (c) => c.toUpperCase()) : "");
  const rules = ruleBrief({ p: full, profile, unknownKeys: missing(full), asked: asked.results || [], calls: calls.results || [], reasons: m.reasons, score: m.score, bdm });
  if (String(env.BRIEF_AI || "").toLowerCase() !== "on" || !env.ANTHROPIC_API_KEY) return { person, score: m.score, mql: m.mql, reasons: m.reasons, brief: rules, source: "rules", profile, profile_score: full.profile_score || 0, unknown };
  // No phone or email goes to the model: only the first name and what they did.
  const clean = acts.map((a) => { const d = {}; for (const k in a.data) if (!/name|phone|whatsapp|email/.test(k)) d[k] = a.data[k]; return { type: a.type, at: a.at.slice(0, 10), data: d }; });
  let brief = "";
  try {
    const res = await claude(env, { system: SYSTEM, smart: true, maxTokens: 500, messages: [{ role: "user", content:
      "Write a call brief in English with an opening line in Kiswahili. Sections: Who they are; What they want; Why they are an MQL (score " + m.score + "); 3 questions to ask (fill the gaps in what we know first); Opening line (Kiswahili). Under 170 words.\n" +
      "What we know: " + JSON.stringify(profile) + "\nStill unknown: " + unknown.join(", ") + "\nQuestions they asked Uliza Ramani: " + JSON.stringify((asked.results || []).map((x) => x.question)) + "\n" +
      "First name: " + String(person.name || "").split(" ")[0] + "\nStage: " + person.stage + "\nRecent calls: " + JSON.stringify((calls.results || []).filter((c) => c.channel === "call").map((c) => ({ at: c.at, summary: c.summary, outcome: c.outcome, next_step: c.next_step }))) + "\nActivity: " + JSON.stringify(clean).slice(0, 8000) }] });
    brief = (res.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
  } catch (e) { brief = ""; }
  return { person, score: m.score, mql: m.mql, reasons: m.reasons, brief: brief || rules, source: brief ? "ai" : "rules", profile, profile_score: full.profile_score || 0, unknown };
}

export async function onRequestGet({ request, env }) {
  const who = await staff(request, env); if (!who) return json({ error: "staff_only" }, 401);
  const pid = new URL(request.url).searchParams.get("person");
  const b = pid && await makeBrief(env, pid, who);
  return b ? json(b) : json({ error: "not_found" }, 404);
}
