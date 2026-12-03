// The call brief, written from what we know, with no AI call: instant, free, and it works before any API key is set.
// Same sections the BDM is used to: who they are, what they want, why they are an MQL, the last call,
// three questions that fill the gaps in the profile (in Kiswahili, the same wording as the SMS questions),
// a Kiswahili opening line, and the offer in approved wording. No dashes, no promises of approval or rates.
import { SMS_Q, LABELS } from "./profile.js";

// Fields to ask about first: the ones that decide whether and how Ramani can help.
const ASK_ORDER = ["goods", "origin", "order_value_usd", "next_order", "pay_method", "city", "frequency", "pain", "years_trading", "clearing_agent"];
const ASK_EXTRA = { clearing_agent: "Nani anakutolea mzigo bandarini?" };

const lower = (s) => String(s || "").charAt(0).toLowerCase() + String(s || "").slice(1);
const end = (s) => /[.!?]\u201d?$/.test(s) ? s : s + "."; // no double full stop after a quote that already ends a sentence
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 3) + "..." : s; };

// p: the people row. profile: describe(p). unknownKeys: missing(p). asked: Uliza questions, newest first.
// calls: recent calls and SMS, newest first. reasons: why they are an MQL (lib/core.js). bdm: the caller's first name.
export function ruleBrief({ p, profile, unknownKeys, asked, calls, reasons, score, bdm }) {
  const first = String(p.name || "").split(" ")[0] || "the importer";
  const lines = [];

  // Who they are
  const who = [];
  if (profile.Imports) who.push("imports " + lower(profile.Imports) + (profile["Buys from"] ? " from " + profile["Buys from"] : ""));
  else if (profile["Buys from"]) who.push("buys from " + profile["Buys from"]);
  if (profile.Business) who.push("business: " + profile.Business);
  if (profile.City) who.push("based in " + profile.City);
  if (profile["Typical order"]) who.push("typical order " + profile["Typical order"]);
  if (profile["How often"]) who.push("orders " + lower(profile["How often"]));
  if (profile["Next order"]) who.push("next order " + lower(profile["Next order"]));
  if (profile["Trading for"]) who.push("trading " + lower(profile["Trading for"]));
  lines.push("Who they are: " + first + (who.length ? ", " + who.join(", ") : ", we know little yet; use the questions below") + ".");

  // What they want: their own words first (an SMS reply, an Uliza question), then their biggest challenge
  const want = [];
  const sms = (calls || []).find((c) => c.channel === "sms" && c.direction === "inbound" && c.transcript && c.outcome !== "profile_answer" && c.outcome !== "stop");
  if (sms) want.push("texted us: “" + clip(sms.transcript, 140) + "”");
  if (asked && asked.length) want.push("asked Uliza: “" + clip(asked[0].question, 140) + "”");
  if (profile["Biggest challenge"]) want.push("biggest challenge is " + lower(profile["Biggest challenge"]));
  if (profile["Pays suppliers by"]) want.push("pays suppliers by " + lower(profile["Pays suppliers by"]));
  if (want.length) lines.push(end("What they want: " + want.join("; ")));

  // Why MQL
  const why = (reasons || []).map((r) => String(r).replace(/\s*\(\+\d+\)$/, "")).slice(0, 4);
  lines.push("Why they are an MQL (score " + (score || 0) + "): " + (why.length ? why.join(", ") : "no scored actions yet") + ".");

  // Last call
  const last = (calls || []).find((c) => c.channel === "call" && (c.summary || c.next_step));
  if (last) lines.push("Last call (" + String(last.at || "").slice(0, 10) + "): " + clip(last.summary || "no summary", 220) + (last.next_step ? " Agreed next step: " + clip(last.next_step, 120) + "." : ""));

  // Three questions that fill the gaps
  const gaps = ASK_ORDER.filter((k) => (unknownKeys || []).includes(k)).slice(0, 3);
  if (gaps.length) {
    lines.push("Ask (to fill the gaps):");
    gaps.forEach((k, i) => lines.push((i + 1) + ". " + (SMS_Q[k] ? SMS_Q[k][0] : ASK_EXTRA[k] || "") + " (" + (LABELS[k] || k) + ")"));
  } else lines.push("Ask: how the last order went and when the next one is.");

  // Opening line in Kiswahili
  const me = bdm ? "ni " + bdm + " kutoka Ramani" : "napiga kutoka Ramani";
  let hook = "Nimekupigia kuhusu uagizaji wa bidhaa zako.";
  if (last && last.next_step) hook = "Nimekupigia kama tulivyokubaliana kwenye simu iliyopita.";
  else if (sms) hook = "Asante kwa ujumbe wako, nimekupigia kukujibu.";
  else if (asked && asked.length) hook = "Nimeona swali lako kwenye Uliza Ramani, nimekupigia kukusaidia zaidi.";
  else if (profile.Imports) hook = "Nimeona unaagiza " + (SMS_Q.goods[1].find((o) => o[1] === p.goods) || [lower(profile.Imports)])[0] + ", nimekupigia kuona tunavyoweza kukusaidia.";
  lines.push("Opening line: “Habari " + first + ", " + me + ". " + hook + "”");

  lines.push("Offer: Ramani pays the supplier and the importer repays as they sell, subject to assessment. Never promise approval or rates.");
  return lines.join("\n");
}
