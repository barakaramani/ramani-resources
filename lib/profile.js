// The importer profile: ten things a BDM needs to know, filled a little at a time from everything a person does.
// Sources, strongest first: what the importer told us (a one tap answer or an SMS reply), what a BDM call revealed,
// what they typed in a form, and what we read from the tool they used. A weaker source never overwrites a stronger one.
import { id } from "./contact.js";

// The ten scored fields, in the order we ask about them. "business" is kept but not scored.
export const FIELDS = ["goods", "origin", "frequency", "order_value_usd", "next_order", "city", "pay_method", "pain", "years_trading", "clearing_agent"];
const ALL = FIELDS.concat(["business"]);
const RANK = { tool: 1, form: 2, call: 3, sms: 4, answer: 4 };
export const USD_TZS = 2650; // only used to turn a TZS order value into a rough USD size

export const LABELS = {
  goods: "Imports", origin: "Buys from", frequency: "How often", order_value_usd: "Typical order", next_order: "Next order",
  city: "City", pay_method: "Pays suppliers by", pain: "Biggest challenge", years_trading: "Trading for", clearing_agent: "Clearing agent", business: "Business",
};
export const GOODS = { household: "Household goods", elec: "Electronics and appliances", build: "Building materials", textile: "Clothes, shoes and bags", food: "Food and drinks",
  cosm: "Cosmetics", med: "Medical and pharmacy", agri: "Farm inputs", mach: "Machinery", parts: "Spare parts and tyres", furn: "Furniture", other: "Other" };
const VALUES = {
  frequency: { monthly: "Every month", quarterly: "Every 2 to 3 months", twice_a_year: "2 or 3 times a year", yearly: "Once a year or less", first_order: "Planning a first order" },
  next_order: { this_month: "This month", "1_3_months": "In 1 to 3 months", later: "Later than 3 months", not_sure: "Not sure yet" },
  pay_method: { bank: "Bank transfer", agent: "Payment agent", mobile: "Mobile money or apps", platform: "Online platform", cash: "Cash on a buying trip" },
  pain: { cash: "Cash to order enough stock", payment: "Paying suppliers safely", suppliers: "Finding suppliers to trust", fx: "Exchange rate changes",
    clearing: "Clearing delays and port charges", permits: "Permits and standards", transport: "Transport upcountry", selling: "Selling stock fast enough", shipping: "Shipping cost" },
  years_trading: { under_1: "Under a year", "1_3": "1 to 3 years", "3_plus": "More than 3 years" },
};

// ---------- normalising ----------
const low = (s) => String(s == null ? "" : s).toLowerCase();
const clip = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);

const GOODS_RX = [
  ["cosm", /cosmet|vipodozi|beauty|hair|wig|lotion|perfume|makeup|skin/], ["parts", /spare|vipuri|spea|parts|tyre|tire|matairi|battery for car|motor/],
  ["textile", /cloth|nguo|shoe|viatu|textile|mitumba|bag|fashion|fabric|kitenge|vitenge/], ["elec", /electr|phone|simu|solar|umeme|power ?bank|appliance|tv|fridge|kettle|cable/],
  ["build", /build|cement|ujenzi|tile|steel|roof|paint|plumb|hardware/], ["food", /food|chakula|beverage|drink|vinywaji|rice|sugar|oil|juice|wine|beer/],
  ["household", /household|nyumbani|kitchen|plastic|utensil|home/], ["med", /medic|dawa|pharma|hospital|clinic/], ["agri", /agri|kilimo|fertili|seed|pesticide|pembejeo/],
  ["mach", /machin|mashine|equipment|generator|pump/], ["furn", /furnit|samani|sofa|mattress/],
];
export function goodsKey(v) {
  const s = low(v).trim(); if (!s) return null;
  if (GOODS[s]) return s;
  const br = s.match(/\[([a-z]+)\]/); if (br && GOODS[br[1]]) return br[1];
  for (const [k, rx] of GOODS_RX) if (rx.test(s)) return k;
  return /^other|nyingine/.test(s) ? "other" : null;
}
const COUNTRIES = [
  ["China", "cn", /\b(china|chinese|guangzhou|yiwu|shenzhen|foshan|alibaba|1688)\b/], ["India", "in", /\b(india|mumbai|delhi)\b/], ["UAE", "ae", /\b(uae|dubai|emirates|sharjah)\b/],
  ["Turkey", "tr", /\b(turkey|uturuki|istanbul|turkiye)\b/], ["Kenya", "ke", /\b(kenya|nairobi|mombasa)\b/], ["South Africa", "za", /\b(south africa|johannesburg)\b/],
  ["Japan", "jp", /\b(japan)\b/], ["Thailand", "th", /\b(thailand)\b/], ["Vietnam", "vn", /\b(vietnam)\b/], ["Pakistan", "pk", /\b(pakistan)\b/], ["Egypt", "eg", /\b(egypt)\b/],
  ["Hong Kong", "hk", /\b(hong kong)\b/], ["Indonesia", "id", /\b(indonesia)\b/], ["Malaysia", "my", /\b(malaysia)\b/], ["South Korea", "kr", /\b(korea)\b/],
  ["UK", "gb", /\b(uk|united kingdom|britain|london)\b/], ["USA", "us", /\b(usa|united states|america)\b/], ["Germany", "de", /\b(germany)\b/], ["Italy", "it", /\b(italy)\b/],
  ["Uganda", "ug", /\b(uganda)\b/], ["Zambia", "zm", /\b(zambia)\b/], ["Saudi Arabia", "sa", /\b(saudi)\b/], ["Oman", "om", /\b(oman)\b/], ["Bangladesh", "bd", /\b(bangladesh)\b/],
];
export function country(v) {
  const raw = low(v).trim(); if (!raw) return null;
  if (/^[a-z]{2}$/.test(raw)) { const c = COUNTRIES.find((x) => x[1] === raw); return c ? c[0] : null; } // a two letter country code
  const s = " " + raw.replace(/[^a-z0-9 ]+/g, " ") + " ";
  for (const [n, , rx] of COUNTRIES) if (rx.test(s)) return n;
  return null;
}
const CITIES = [["Dar es Salaam", /dar|dsm|kariakoo|kinondoni|ilala|temeke|ubungo|kigamboni/], ["Arusha", /arusha/], ["Mwanza", /mwanza/], ["Dodoma", /dodoma/], ["Mbeya", /mbeya/],
  ["Zanzibar", /zanzibar|unguja|pemba|znz/], ["Morogoro", /morogoro/], ["Moshi", /moshi|kilimanjaro/], ["Tanga", /tanga/], ["Kigoma", /kigoma/], ["Iringa", /iringa/],
  ["Tabora", /tabora/], ["Mtwara", /mtwara/], ["Shinyanga", /shinyanga|kahama/], ["Songea", /songea|ruvuma/], ["Musoma", /musoma|mara/], ["Bukoba", /bukoba|kagera/], ["Singida", /singida/]];
export function city(v) {
  const s = low(v); if (!s.trim()) return null;
  for (const [n, rx] of CITIES) if (rx.test(s)) return n;
  return /^other|nyingine/.test(s) ? "Other" : (s.length <= 40 && /^[a-z .'-]+$/.test(s) ? clip(v, 40).replace(/\b\w/g, (c) => c.toUpperCase()) : null);
}
function num(v) { const m = String(v == null ? "" : v).replace(/,/g, "").match(/\d+(\.\d+)?/); return m ? Number(m[0]) : NaN; }
export function usd(v, currency) {
  let n = typeof v === "number" ? v : num(v); if (!(n > 0)) return null;
  const cur = low(currency || v);
  if (/\bm\b|million|mil/.test(low(v)) && n < 10000) n *= 1e6;
  if (/tzs|tsh|shilling/.test(cur)) n = n / USD_TZS;
  n = Math.round(n);
  return n >= 100 && n <= 50e6 ? n : null;
}
function band(text) { // order size answers given as bands
  const s = low(text);
  if (/under usd 5,?000|chini ya usd 5/.test(s)) return 3000;
  if (/5,?000 to 20,?000|5,?000 hadi 20/.test(s)) return 12000;
  if (/20,?000 to 100,?000|20,?000 hadi 100/.test(s)) return 50000;
  if (/over usd 100,?000|zaidi ya usd 100/.test(s)) return 150000;
  return null;
}
function years(text) {
  const s = low(text);
  if (/less than (6 months|1 year)|under a year|chini ya mwaka|6 to 12 months|^under_1$/.test(s)) return "under_1";
  if (/1 to 2 years|1 to 3 years|mwaka 1|^1_3$/.test(s)) return "1_3";
  if (/2 to 5 years|more than (3|5) years|zaidi ya miaka|^3_plus$/.test(s)) return "3_plus";
  return null;
}
function frequency(text) {
  const s = low(text);
  if (VALUES.frequency[s]) return s;
  if (/not yet|first|bado/.test(s)) return "first_order";
  if (/more than 12|6 to 12|every month|monthly|kila mwezi/.test(s)) return "monthly";
  if (/3 to 5|2 to 3 months|quarter/.test(s)) return "quarterly";
  if (/1 or 2|2 or 3 times|twice/.test(s)) return "twice_a_year";
  if (/once a year|yearly|mara moja/.test(s)) return "yearly";
  return null;
}
function payMethod(text) {
  const s = low(text); if (VALUES.pay_method[s]) return s;
  if (/bank|benki/.test(s)) return "bank"; if (/agent|wakala/.test(s)) return "agent"; if (/mobile|simu|app/.test(s)) return "mobile";
  if (/alibaba|platform|online|jukwaa/.test(s)) return "platform"; if (/cash|taslimu/.test(s)) return "cash"; return null;
}
function pain(text) {
  const s = low(text); if (VALUES.pain[s]) return s;
  const map = [["cash", /cash to order|stock money|pesa za kuagiza|capital|mtaji/], ["payment", /paying suppliers|kuwalipa/], ["suppliers", /finding suppliers|wasambazaji wa kuaminika|trust/],
    ["fx", /exchange|dollar|dola|fx/], ["clearing", /clearing|port|bandari|kutoa mzigo|demurrage/], ["permits", /permit|standard|vibali|tbs/], ["transport", /transport upcountry|usafiri/],
    ["selling", /selling|kuuza/], ["shipping", /shipping cost|freight|usafirishaji/]];
  for (const [k, rx] of map) if (rx.test(s)) return k; return null;
}
function nextOrder(v) {
  const s = low(v); if (VALUES.next_order[s]) return s;
  const today = new Date().toISOString().slice(0, 10);
  const dates = [].concat(v || []).map((x) => String(x).slice(0, 10)).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x) && x >= today).sort();
  return dates[0] || null;
}

// One value for one field, cleaned. Returns null when it does not make sense.
export function clean(field, v) {
  if (v == null || v === "") return null;
  switch (field) {
    case "goods": return goodsKey(v);
    case "origin": return country(v) || (/^other|somewhere|kwingine/.test(low(v)) ? "Other" : null);
    case "order_value_usd": return typeof v === "number" ? usd(v, "usd") : (band(v) || usd(v));
    case "frequency": return frequency(v);
    case "next_order": return nextOrder(v);
    case "city": return city(v);
    case "pay_method": return payMethod(v);
    case "pain": return pain(v);
    case "years_trading": return years(v);
    case "clearing_agent": return clip(v, 80) || null;
    case "business": return clip(v, 80) || null;
    default: return null;
  }
}

// ---------- reading facts out of what people do ----------
// tool_context comes from the page (site/config.js): {page, fields: {key: "Label: shown value [raw]"}}.
export function fromToolContext(tc) {
  const out = []; if (!tc || typeof tc !== "object") return out;
  const fields = tc.fields && typeof tc.fields === "object" ? tc.fields : {};
  for (const k of Object.keys(fields).slice(0, 60)) {
    const line = String(fields[k] || ""), i = line.indexOf(":");
    const label = low(i > 0 ? line.slice(0, i) : k), val = (i > 0 ? line.slice(i + 1) : line).trim();
    if (!val) continue;
    const key = low(k);
    if (/order value|goods value|value of (the )?goods|invoice value|order amount|thamani|fob|cost of goods|goods cost/.test(label + " " + key)) {
      const cur = /tzs|tsh/.test(label + " " + val) ? "tzs" : "usd"; const u = usd(val, cur); if (u) out.push(["order_value_usd", u]); continue;
    }
    if (/goods|product|category|bidhaa|aina|importing|what do you/.test(label + " " + key)) { const g = goodsKey(val); if (g && g !== "other") out.push(["goods", g]); continue; }
    if (/origin|ship from|shipping from|supplier country|country of|from country|buy from|nchi|kutoka|source/.test(label + " " + key)) { const c = country(val); if (c) out.push(["origin", c]); continue; }
    if (/destination|deliver to|your city|town|region|mkoa|mji|sell in/.test(label + " " + key)) { const c = city(val); if (c && c !== "Other") out.push(["city", c]); continue; }
  }
  return out.map(([field, value]) => ({ field, value, source: "tool" }));
}

// Facts from one lead action (the type and data posted to /api/lead).
export function fromSubmission(type, d) {
  d = d || {};
  const f = [], add = (field, v, source) => { const c = clean(field, v); if (c != null) f.push({ field, value: c, source }); };
  if (d.tool_context) f.push(...fromToolContext(d.tool_context));
  if (d.region && type !== "trip_alerts") add("city", d.region, "form");
  switch (type) {
    case "profile_answer": if (ALL.includes(d.field)) add(d.field, d.value, "answer"); break;
    case "quote_request":
      add("business", d.business, "form"); add("goods", d.goods, "form"); add("origin", d.country, "form");
      if (d.order_value_tzs) add("order_value_usd", usd(d.order_value_tzs, "tzs"), "form");
      add("years_trading", d.trading, "form"); break;
    case "import_plan": add("goods", d.goods, "tool"); add("origin", d.origin, "tool"); add("order_value_usd", Number(d.value_usd) || null, "tool"); add("city", d.destination, "tool"); break;
    case "readiness_score": case "finance_interest": {
      const a = d.answers || {}; add("years_trading", a.q1, "answer"); add("order_value_usd", band(a.q7), "answer"); break;
    }
    case "importer_survey":
      add("goods", d.goods, "answer"); add("origin", [].concat(d.from || [])[0], "answer"); add("frequency", d.times, "answer");
      add("order_value_usd", band(d.value), "answer"); add("pay_method", [].concat(d.pay || [])[0], "answer"); add("pain", [].concat(d.pain || [])[0], "answer");
      if (/cargo agent/i.test(d.clear || "")) add("clearing_agent", "Uses a cargo agent", "answer"); break;
    case "trip_alerts": add("origin", d.country || d.country_code, "form"); break;
    case "season_alert": add("next_order", d.dates, "form"); break;
    case "registration": add("business", d.co, "form"); add("city", d.loc, "form"); break;
  }
  return f;
}

// ---------- saving ----------
// Applies facts to a person. Keeps a log line per change, never lets a weaker source overwrite a stronger one,
// and updates the profile score (how many of the ten fields are known).
// opts.fillOnly: only fill fields that are empty (used for answers sent with a phone number the visitor has not proven).
export async function applyFacts(env, personId, facts, now, opts = {}) {
  now = now || new Date().toISOString();
  const best = {};
  for (const x of facts || []) { if (!ALL.includes(x.field) || x.value == null) continue; const b = best[x.field]; if (!b || RANK[x.source] >= RANK[b.source]) best[x.field] = x; }
  const cols = "id, " + ALL.join(", ");
  const cur = await env.DB.prepare("SELECT " + cols + " FROM people WHERE id = ?1").bind(personId).first();
  if (!cur) return { changed: 0 };
  const list = Object.values(best);
  let lastSrc = {};
  if (list.length) {
    const r = await env.DB.prepare("SELECT field, source FROM profile_facts WHERE person_id = ?1 ORDER BY at DESC").bind(personId).all();
    for (const x of r.results || []) if (!(x.field in lastSrc)) lastSrc[x.field] = x.source;
  }
  const stmts = [], after = Object.assign({}, cur);
  for (const x of list) {
    const have = cur[x.field];
    if (have != null && have !== "" && String(have) === String(x.value)) continue;
    if (opts.fillOnly && have != null && have !== "") continue;
    if (have != null && have !== "" && RANK[x.source] < RANK[lastSrc[x.field] || "tool"]) continue;
    after[x.field] = x.value;
    stmts.push(env.DB.prepare("UPDATE people SET " + x.field + " = ?2 WHERE id = ?1").bind(personId, x.value));
    stmts.push(env.DB.prepare("INSERT INTO profile_facts (id, person_id, field, value, source, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").bind(id("f_"), personId, x.field, String(x.value), x.source, now));
  }
  const score = FIELDS.filter((k) => after[k] != null && after[k] !== "").length;
  stmts.push(env.DB.prepare("UPDATE people SET profile_score = ?2, profile_updated = CASE WHEN ?3 > 0 THEN ?4 ELSE profile_updated END WHERE id = ?1").bind(personId, score, stmts.length, now));
  await env.DB.batch(stmts);
  return { changed: (stmts.length - 1) / 2, score };
}

// The profile in plain words, for a BDM or the AI brief.
export function describe(p) {
  const out = {};
  for (const k of ALL) {
    const v = p && p[k]; if (v == null || v === "") continue;
    if (k === "goods") out[LABELS[k]] = GOODS[v] || v;
    else if (k === "order_value_usd") out[LABELS[k]] = "about USD " + Number(v).toLocaleString("en-US") + " (TZS " + Math.round(v * USD_TZS / 1e6) + "M)";
    else if (VALUES[k] && VALUES[k][v]) out[LABELS[k]] = VALUES[k][v];
    else out[LABELS[k]] = String(v);
  }
  return out;
}
export function missing(p) { return FIELDS.filter((k) => !p || p[k] == null || p[k] === ""); }

// ---------- profile questions by SMS (Kiswahili, answered with a number) ----------
export const SMS_Q = {
  goods: ["Unaagiza bidhaa gani zaidi?", [["vipodozi", "cosm"], ["vipuri na matairi", "parts"], ["nguo na viatu", "textile"], ["vifaa vya umeme", "elec"], ["vifaa vya ujenzi", "build"], ["vyakula na vinywaji", "food"], ["bidhaa za nyumbani", "household"], ["nyingine", "other"]]],
  origin: ["Unanunua bidhaa zako kutoka nchi gani zaidi?", [["China", "China"], ["India", "India"], ["Dubai", "UAE"], ["Uturuki", "Turkey"], ["Kenya", "Kenya"], ["nyingine", "Other"]]],
  frequency: ["Unaagiza mzigo mara ngapi?", [["kila mwezi", "monthly"], ["kila miezi 2 hadi 3", "quarterly"], ["mara 2 au 3 kwa mwaka", "twice_a_year"], ["mara moja kwa mwaka au chini", "yearly"], ["bado, napanga oda ya kwanza", "first_order"]]],
  order_value_usd: ["Oda yako ya kawaida ina thamani gani?", [["chini ya TZS milioni 10", 2500], ["TZS milioni 10 hadi 50", 11000], ["TZS milioni 50 hadi 200", 47000], ["zaidi ya TZS milioni 200", 100000]]],
  next_order: ["Unapanga kuagiza tena lini?", [["mwezi huu", "this_month"], ["ndani ya miezi 1 hadi 3", "1_3_months"], ["baada ya miezi 3", "later"], ["sina uhakika", "not_sure"]]],
  city: ["Biashara yako iko mji gani?", [["Dar es Salaam", "Dar es Salaam"], ["Arusha", "Arusha"], ["Mwanza", "Mwanza"], ["Dodoma", "Dodoma"], ["Mbeya", "Mbeya"], ["Zanzibar", "Zanzibar"], ["mji mwingine", "Other"]]],
  pay_method: ["Unamlipaje msambazaji wako kwa kawaida?", [["uhamisho wa benki", "bank"], ["wakala wa malipo", "agent"], ["pesa za simu au programu", "mobile"], ["Alibaba au jukwaa la mtandaoni", "platform"], ["taslimu kwenye safari", "cash"]]],
  pain: ["Changamoto yako kubwa zaidi kwenye uagizaji ni ipi?", [["pesa za kuagiza stoku", "cash"], ["kumlipa msambazaji kwa usalama", "payment"], ["kupata msambazaji wa kuaminika", "suppliers"], ["gharama ya usafirishaji", "shipping"], ["kutoa mzigo bandarini", "clearing"], ["vibali na viwango", "permits"]]],
  years_trading: ["Biashara yako ina muda gani?", [["chini ya mwaka 1", "under_1"], ["mwaka 1 hadi 3", "1_3"], ["zaidi ya miaka 3", "3_plus"]]],
};
export function smsQuestion(field) {
  const q = SMS_Q[field]; if (!q) return null;
  return "Ramani: " + q[0] + " Jibu namba: " + q[1].map((o, i) => (i + 1) + " " + o[0]).join(", ") + ". STOP kusitisha.";
}
export function parseSmsAnswer(field, text) {
  const q = SMS_Q[field]; if (!q) return null;
  const t = String(text || "").trim(), m = t.match(/^\s*(\d{1,2})\b/);
  if (m) { const o = q[1][Number(m[1]) - 1]; return o ? clean(field, o[1]) : null; }
  if (t.length > 40) return null; // a long message is a question, not an answer
  for (const o of q[1]) if (low(t).includes(low(o[0]))) return clean(field, o[1]);
  return clean(field, t);
}
