// Call results and SMS reply drafts written from rules, with no AI call: free, instant, and working before any API key is set.
// Used by /api/semacall/webhook (after each call) and lib/sms.js (when an importer texts us). Set CALL_AI = on or SMS_AI = on
// (with ANTHROPIC_API_KEY) to let Claude write them instead; these rules are the fallback if that call fails.
// Rules are careful on purpose: a profile fact is only taken from a call when the transcript names exactly one answer,
// and only for fields we do not know yet, so a BDM's question ("from China?") never overwrites what the importer told us.

import { describe } from "./profile.js";

const DAY = 864e5;
const low = (s) => " " + String(s || "").toLowerCase().replace(/[^a-z0-9À-ɏ]+/g, " ") + " ";
const lc = (s) => { s = String(s || ""); return /^[A-Z][a-z]/.test(s) && !/^(China|Turkey|India|Kenya|Japan|Dubai|UAE|South|Dar|Mwanza|Arusha|Dodoma|Mbeya|Zanzibar|Morogoro|Moshi|Tanga|Kigoma|Iringa)/.test(s) ? s[0].toLowerCase() + s.slice(1) : s; };
const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 3).trim() + "..." : s; };
const day = (now, plus) => new Date(new Date(now).getTime() + plus * DAY).toISOString().slice(0, 10);
const has = (t, words) => words.some((w) => t.includes(" " + w + " ") || (w.includes(" ") && t.includes(w)));

// Kiswahili and English words for each outcome. The order of the checks below matters: "not interested" before "interested".
const W = {
  noAnswer: ["hakupokea", "hakupatikana", "voicemail", "no answer", "didn t pick", "switched off"],
  notFit: ["sio mwagizaji", "siagizi", "i don t import", "not an importer", "wrong number", "namba sio"],
  notNow: ["sitaki", "sihitaji", "sina haja", "hapana asante", "not interested", "no thanks", "don t need", "not now", "bado sijawa tayari"],
  callBack: ["nipigie baadaye", "nipigie kesho", "nipigie tena", "piga baadaye", "call me later", "call me tomorrow", "call back", "niko kazini", "nina kikao", "busy now"],
  apply: ["fomu", "maombi", "kuomba", "apply", "application", "nitajaza", "nitumie fomu"],
  yes: ["ndiyo", "nataka", "nitumie", "naomba", "sawa", "interested", "send me", "yes", "nipe maelezo", "nina oda", "oda ijayo"],
};
const OBJ = [["price of finance", ["riba", "interest", "rate", "gharama", "ghali", "expensive", "cost"]], ["collateral", ["dhamana", "collateral", "security"]],
  ["trust", ["kuamini", "utapeli", "scam", "trust"]], ["timing", ["muda", "time", "haraka", "urgent"]], ["paperwork", ["nyaraka", "documents", "tin", "leseni", "license"]]];

const GOODS = [["cosm", ["vipodozi", "cosmetics", "perfume", "manukato", "lotion", "hair products"]], ["parts", ["vipuri", "spare parts", "spares", "matairi", "tyres", "tires"]],
  ["textile", ["nguo", "viatu", "mitumba", "clothes", "shoes", "fabric", "vitenge"]], ["elec", ["electronics", "vifaa vya umeme", "tv", "solar", "sola"]],
  ["build", ["saruji", "cement", "nondo", "vifaa vya ujenzi", "building materials", "tiles", "vigae", "mabati"]], ["food", ["vyakula", "chakula", "food", "mchele", "sukari", "mafuta ya kupikia"]],
  ["household", ["vyombo", "household", "furniture", "samani"]]];
const ORIGINS = [["China", ["china", "guangzhou", "yiwu", "shenzhen", "foshan", "alibaba"]], ["UAE", ["dubai", "uae", "sharjah"]], ["India", ["india", "mumbai", "delhi"]],
  ["Turkey", ["uturuki", "turkey", "istanbul"]], ["Kenya", ["kenya", "nairobi", "mombasa"]], ["Japan", ["japan", "japani"]], ["South Africa", ["south africa", "afrika kusini"]]];
const CITIES = [["Dar es Salaam", ["dar", "dar es salaam", "dsm", "kariakoo", "kinondoni", "ilala", "temeke", "ubungo", "kigamboni"]], ["Arusha", ["arusha"]], ["Mwanza", ["mwanza"]],
  ["Dodoma", ["dodoma"]], ["Mbeya", ["mbeya"]], ["Zanzibar", ["zanzibar", "unguja", "pemba"]], ["Morogoro", ["morogoro"]], ["Moshi", ["moshi"]], ["Tanga", ["tanga"]], ["Kigoma", ["kigoma"]], ["Iringa", ["iringa"]]];
const PAY = [["bank", ["benki", "bank", "transfer", "swift"]], ["agent", ["wakala", "agent"]], ["mobile", ["mpesa", "m pesa", "tigo pesa", "airtel money", "pesa za simu"]],
  ["platform", ["alibaba", "trade assurance", "paypal"]], ["cash", ["taslimu", "cash", "keshi"]]];
const NEXT = [["this_month", ["mwezi huu", "this month", "wiki hii", "this week"]], ["1_3_months", ["mwezi ujao", "next month", "miezi miwili", "miezi mitatu", "in two months"]]];
const FREQ = [["monthly", ["kila mwezi", "every month", "monthly"]], ["quarterly", ["kila miezi mitatu", "every three months", "kila miezi miwili"]], ["yearly", ["mara moja kwa mwaka", "once a year"]]];

// Exactly one value named in the text, or nothing.
function one(t, table) { const hit = table.filter(([, ws]) => has(t, ws)).map(([v]) => v); return hit.length === 1 ? hit[0] : null; }

export function outcomeOf({ text, disposition, duration, hasTranscript }) {
  const d = String(disposition || "").toLowerCase(), t = low(text);
  if (/no.?answer|busy|missed|unanswered|failed|voicemail/.test(d) || (!hasTranscript && (+duration || 0) < 15)) return "no_answer";
  if (/not.?a.?fit|wrong/.test(d)) return "not_a_fit";
  if (/not.?interested|declin|refus/.test(d)) return "not_now";
  if (/call.?back|later|resubmit/.test(d)) return "call_back";
  if (/interest|success|verified|complete|sale|won/.test(d)) return "interested";
  if (has(t, W.noAnswer)) return "no_answer";
  if (has(t, W.notFit)) return "not_a_fit";
  if (has(t, W.notNow)) return "not_now";
  if (has(t, W.callBack)) return "call_back";
  if (has(t, W.yes) || has(t, W.apply)) return "interested";
  return hasTranscript ? "interested" : "call_back"; // a real conversation with no refusal: treat as interest, the BDM can correct it
}

function whenAsked(t, now) {
  if (has(t, ["keshokutwa", "day after tomorrow"])) return day(now, 2);
  if (has(t, ["kesho", "tomorrow"])) return day(now, 1);
  if (has(t, ["wiki ijayo", "next week"])) return day(now, 7);
  if (has(t, ["mwezi ujao", "next month"])) return day(now, 30);
  return null;
}

const LABEL = { interested: "Interested", call_back: "Asked for a call back", no_answer: "No answer", not_now: "Not now", not_a_fit: "Not a fit" };

// The CRM update after a call, in the same shape as the AI version: {summary, outcome, stage, next_step, next_date, objections, sms_sw, facts}.
// known: the people row, so only missing fields are filled. bdmName and first sign and address the SMS.
export function callByRules({ semaSummary, transcript, notes, disposition, duration, first, bdmName, known, now }) {
  const text = [semaSummary, transcript, notes].filter(Boolean).join("\n"), t = low(text), hasT = !!(transcript && String(transcript).trim().length > 40);
  const outcome = outcomeOf({ text, disposition, duration, hasTranscript: hasT || !!semaSummary });
  const applying = outcome === "interested" && has(t, W.apply);
  const stage = outcome === "not_a_fit" ? "lost" : applying ? "application" : outcome === "interested" ? "SQL" : null;
  const asked = whenAsked(t, now);
  const plan = {
    interested: applying ? ["Help them finish the application", 2] : ["Send how supplier payment works and the documents list, then follow up", 2],
    call_back: ["Call back" + (asked ? " on the day they asked" : ""), 1], no_answer: ["Try again; an SMS has been drafted", 1],
    not_now: ["Check in again before their next order", 60], not_a_fit: ["No follow up needed", 0],
  }[outcome];
  const next_date = outcome === "not_a_fit" ? "" : (asked && outcome !== "not_now" ? asked : day(now, plan[1]));
  const objections = OBJ.filter(([, ws]) => has(t, ws)).map(([k]) => k);

  // Facts, only for fields we do not know yet and only when the call names exactly one answer.
  const facts = [], need = (k) => !known || known[k] == null || known[k] === "";
  if (hasT || semaSummary) {
    const add = (k, v) => { if (v && need(k)) facts.push({ field: k, value: v, source: "call" }); };
    add("goods", one(t, GOODS)); add("origin", one(t, ORIGINS)); add("city", one(t, CITIES)); add("pay_method", one(t, PAY));
    add("next_order", one(t, NEXT)); add("frequency", one(t, FREQ));
    const ca = String(text).match(/\b([A-Z][A-Za-z&]+(?: [A-Z][A-Za-z&]+)? (?:Clearing|Logistics|Freight|Forwarders?|Shipping))\b/g);
    if (ca && new Set(ca).size === 1) add("clearing_agent", ca[0]);
    const yrs = t.match(/ (?:miaka|years?) (\d{1,2}) | (\d{1,2}) (?:years?|yrs) /); if (yrs) { const n = +(yrs[1] || yrs[2]); add("years_trading", n < 1 ? "under_1" : n <= 3 ? "1_3" : "3_plus"); }
  }

  const mins = Math.floor((+duration || 0) / 60) + ":" + String(Math.round(+duration || 0) % 60).padStart(2, "0");
  const learned = facts.length ? " Learned: " + Object.entries(describe(Object.fromEntries(facts.map((f) => [f.field, f.value])))).map(([k, v]) => lc(k) + " " + lc(v)).join(", ") + "." : "";
  const worries = objections.length ? " Concerns: " + objections.join(", ") + "." : "";
  const summary = clip(semaSummary ? semaSummary : LABEL[outcome] + (duration ? " (" + mins + " call)" : "") + ".", 420) + (semaSummary ? "" : learned + worries);

  const who = first ? "Habari " + first : "Habari", me = (bdmName ? bdmName + ", " : "") + "Ramani";
  const when = asked ? (asked === day(now, 1) ? "kesho" : "tarehe " + asked.split("-").reverse().join("/")) : "hivi karibuni";
  const sms_sw = {
    interested: applying ? `${who}, asante kwa mazungumzo. Nitakutumia fomu ya maombi na nitakusaidia kuijaza. Kila maombi yanafanyiwa tathmini. ${me}`
      : `${who}, asante kwa mazungumzo. Nitakutumia maelezo ya jinsi Ramani inavyomlipa msambazaji wako, na unalipa unapouza, kwa tathmini. ${me}`,
    call_back: `${who}, asante. Nitakupigia tena ${when} kama tulivyokubaliana. ${me}`,
    no_answer: `${who}, nimejaribu kukupigia kutoka Ramani kuhusu uagizaji wako. Nitakupigia tena, au nipigie kwa namba hii. ${me}`,
    not_now: `${who}, asante kwa muda wako. Ukihitaji msaada wa kulipa msambazaji kwa oda ijayo, tupo. ${me}`,
    not_a_fit: "",
  }[outcome];
  return { summary, outcome, stage, next_step: plan[0], next_date, objections, sms_sw: sms_sw ? clip(sms_sw, 300) : "", facts };
}

// A suggested reply when an importer texts us, for the BDM to edit and approve. Same shape as the AI version: {outcome, reply}.
export function smsByRules({ text, first, bdmName }) {
  const t = low(text), who = first ? "Habari " + first : "Habari", me = bdmName || "BDM wetu", sign = "Ramani";
  let outcome = "other";
  if (has(t, W.notNow) || has(t, W.notFit)) outcome = "not_interested";
  else if (has(t, W.yes) || has(t, W.callBack) || has(t, W.apply)) outcome = "interested";
  else if (/\?/.test(text) || has(t, ["je", "vipi", "gani", "ngapi", "how", "what", "when", "where", "bei", "price"])) outcome = "question";
  const asksPrice = has(t, ["bei", "price", "riba", "interest", "gharama", "rate"]);
  const reply = {
    interested: `${who}, asante kwa ujumbe wako. ${me} atakupigia leo kuzungumza kuhusu oda yako. ${sign}`,
    question: asksPrice ? `${who}, asante kwa swali lako. Gharama inategemea oda yako na tathmini, kwa hiyo ${me} atakupigia leo kukueleza. ${sign}`
      : `${who}, asante kwa swali lako. ${me} atakupigia leo kukujibu vizuri. ${sign}`,
    not_interested: `${who}, sawa, asante kwa kutujulisha. Ukihitaji msaada wa kulipa msambazaji siku nyingine, tupo. ${sign}`,
    other: `${who}, asante kwa ujumbe wako. ${me} atawasiliana nawe hivi karibuni. ${sign}`,
  }[outcome];
  return { outcome, reply: clip(reply, 300) };
}
