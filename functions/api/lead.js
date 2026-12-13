// Cloudflare Pages Function: POST /api/lead
// Every Ramani form posts here. A person is stored once, matched by email OR phone.
// One time actions (newsletter, community join, a given download ...) are kept once per person.
// Other actions (quote requests and similar) are kept, linked to the same person.
// After each new action the person's MQL score is updated (needs schema_v2.sql).
// Binding needed: D1 database bound as DB (Pages project > Settings > Functions > D1 bindings).

import { KB } from "../../lib/kb.js";
import { makeCore } from "../../lib/core.js";
import { activity } from "../../lib/contact.js";
import { autoEmail, sendToPerson } from "../../lib/email.js";
import { autoSms } from "../../lib/autosms.js";
import { turnstileOk } from "../../lib/turnstile.js";
import { fromSubmission, applyFacts } from "../../lib/profile.js";
import { otpOn, tokenFor } from "../../lib/verify.js";
import { assignAndHandOff } from "../../lib/assign.js";
import { toTracker } from "../../lib/tracker.js";
const core = makeCore(KB);

const ONCE = { tool_lead:1, newsletter:1, community_join:1, registration:1, trip_alerts:1, rate_alert:1,
  freedays_alert:1, partner_review:1, dataroom_request:1, download:"item", download_notify:"item",
  academy_certificate:"item", academy_enroll:"item", importer_survey:1, report_notify:1, meetup_rsvp:"item", meetup_interest:"item" };
const THIRD = { agent_referral:["client_phone"], bank_referral:["phone"] };
const ALLOWED = new Set([...Object.keys(ONCE), ...Object.keys(THIRD), "quote_request", "request", "readiness_score", "finance_interest", "import_plan", "invoice_generator", "webinar_topic", "callback_request", "proforma_request", "uliza_question", "repay_reminder", "demurrage_alert", "season_alert", "result_export", "profile_answer"]);

function phone(p){
  p = String(p || "").replace(/[^\d+]/g, ""); if (p[0] === "+") p = p.slice(1); if (p.startsWith("00")) p = p.slice(2);
  if (/^0[67]\d{8}$/.test(p)) p = "255" + p.slice(1); else if (/^[67]\d{8}$/.test(p)) p = "255" + p;
  return /^\d{9,15}$/.test(p) ? "+" + p : null;
}
function email(e){ e = String(e || "").trim().toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 200 ? e : null; }
// Request validation: form data must look like something a real form sends: an object of short values, with
// small lists or nested objects allowed (utm tags, a list of containers). Anything bigger, deeper or stranger is
// refused before it reaches the database. The whole request is also capped at 20 KB.
// The community waitlist and meetup booking carry one tap answers. They reach the MQL Tracker as notes and fill the
// intake answers. Hot: importing now, next order within 3 months and an order of TZS 10M or more; hot people go onto Leads.
// A visitor who came from a Facebook or Instagram ad (site/config.js keeps the utm tags): the sheet shows the ad as where they came from.
// An ad link: utm_source fb, ig, facebook, instagram or meta, with utm_medium paid (or cpc, ad, ads, paid_social) or a campaign name.
export function adSource(d) {
  const a = d && d.ad_source && typeof d.ad_source === "object" ? d.ad_source : null;
  if (!a) return null;
  const s = String(a.source || "").toLowerCase(), m = String(a.medium || "").toLowerCase(), c = String(a.campaign || "").slice(0, 80);
  const ig = /^(ig|instagram)$/.test(s), fb = /^(fb|facebook|meta|an|msg)$/.test(s);
  // Google Ads: auto tagging adds gclid (or gbraid, wbraid) to the link, so no utm is needed
  const gg = a.g === true || /^(google|adwords|gads)$/.test(s);
  if (!ig && !fb && !gg) return null;
  if (a.g !== true && !/^(paid|cpc|ppc|ad|ads|paid_?social|paidsocial|paid_?search)$/.test(m) && !c) return null;
  return { platform: gg ? "Google ad" : ig ? "Instagram ad" : "Facebook ad", touch: "Website", note: "Ad" + (c ? " campaign " + c : "") + (a.page ? " to " + String(a.page).slice(0, 60) : "") };
}

export function trackerExtra(type, d) {
  const base = trackerBase(type, d), ad = adSource(d);
  if (!ad) return base;
  return { ...base, platform: ad.platform, touch: base.touch || ad.touch, notes: [ad.note, base.notes].filter(Boolean).join("; ").slice(0, 400) };
}

// Partner tools (the bank and lender tools, the clearing agent tools): whoever signs up there is a possible partner for
// Iain, not an importer, so they go to the Partners tab. The bank gate sends inst (or institution); the clearing agent gate sends co and lic.
// Asking for something (a check of their institution, the data room) means they want to talk, so Iain is alerted (hot).
export function partnerFromForm(type, d, name, ph, em) {
  const bankGate = type === "partner_review" || type === "dataroom_request" || (type === "registration" && !!(d.inst || d.institution));
  const agentGate = type === "registration" && !bankGate && !!(d.co || d.lic);
  if (!bankGate && !agentGate) return null;
  const s = (v, n = 120) => String(v == null ? "" : v).slice(0, n);
  const role = s(d.role, 80);
  const what = type === "partner_review" ? "Asked Ramani to check their institution on the bank tools"
    : type === "dataroom_request" ? "Asked for the Ramani data room on the bank tools"
    : bankGate ? "Registered on the bank and lender tools" : "Registered on the clearing agent tools" + (d.lic ? ", licence " + s(d.lic, 40) : "");
  const agentTypes = ["Clearing agent", "Freight forwarder", "Clearing and forwarding"];
  return {
    kind: "partner", name: s(name), phone: ph || "", email: em || "", what, hot: type !== "registration",
    company: s(bankGate ? (d.inst === "__other" ? d.other : d.inst || d.institution) : d.co),
    type: bankGate ? (/investor|dfi/i.test(role) ? "Other" : "Bank officer") : (agentTypes.includes(role) ? role : "Clearing agent"),
    role, where: s(bankGate ? d.country : d.loc, 80),
  };
}

// A client referred on the partner tools: a lead for the MQL Tracker, credited to the partner who referred them.
// site/config.js adds the referrer's own contact (from the partner gate on the page) as data.referrer.
export function referralFromForm(type, d, ph) {
  if (type !== "bank_referral" && type !== "agent_referral") return null;
  const s = (v, n = 120) => String(v == null ? "" : v).slice(0, n);
  const r = d.referrer && typeof d.referrer === "object" ? d.referrer : {};
  const bank = type === "bank_referral";
  const amount = bank ? (d.amount_usd ? "USD " + s(d.amount_usd, 20) : "") : (d.amount_tzs ? "TZS " + s(d.amount_tzs, 20) : "");
  return {
    kind: "referral", client: s(bank ? d.contact || d.customer : d.client), business: s(bank ? d.customer : ""), phone: ph || "",
    need: s(d.need, 80), amount, sector: s(d.sector, 60), consent: d.customer_consent === true || d.client_consent === true,
    by: { name: s(r.name || d.referred_by || String(d.agent || "").split("·")[0].trim()), company: s(r.company), role: s(r.role, 80),
      phone: phone(r.phone) || "", email: email(r.email) || "", type: bank ? "Bank officer" : "Clearing agent" },
  };
}

// High intent forms: a finance quote (importer tools) or a proforma for Ramani to pay (pay your supplier).
// These go straight onto Leads with what they asked for, their answers and a follow up date before they must pay.
// A finance enquiry, a call back request or a readiness score of 60 or more is also hot. Under 6 months of trading never is.
const TRADING = { "Less than 6 months": "Under 6 months", "More than 3 years": "Over 3 years" };
export function leadIntent(type, d, today = new Date()) {
  const s = (v, n = 60) => String(v == null ? "" : v).slice(0, n).trim();
  const trading = TRADING[s(d.trading)] || s(d.trading);
  const young = trading === "Under 6 months";
  if (type === "quote_request" || type === "proforma_request") {
    const quote = type === "quote_request";
    const when = s(quote ? d.needed_by : d.pay_by, 10), date = /^\d{4}-\d{2}-\d{2}$/.test(when) ? when : "";
    const days = date ? Math.round((Date.parse(date) - today.getTime()) / 864e5) : null;
    const nextOrder = days == null ? "" : days <= 31 ? "This month" : days <= 92 ? "In 1 to 3 months" : "Later";
    const n = Number(quote ? d.order_value_tzs : d.amount);
    const cur = quote ? "TZS" : (s(d.currency, 3).toUpperCase() || "USD");
    const orderValue = Number.isFinite(n) && n > 0 ? cur + " " + Math.round(n).toLocaleString("en-GB") : "";
    const answers = { product: s(d.goods), countries: s(d.supplier_country), trading, orderValue, nextOrder,
      financing: s(quote ? d.need : "Pay my supplier"), tin: s(d.tin, 10) };
    const ref = s(d.reference, 12);
    const summary = [(quote ? "Finance quote" : "Proforma") + (ref ? " " + ref : "") + (quote ? "" : " for Ramani to pay"),
      answers.financing && quote ? answers.financing : "", answers.product, answers.countries && "from " + answers.countries, orderValue,
      date && (quote ? "needed by " : "pay by ") + date, trading && "trading " + trading.toLowerCase(),
      quote && d.documents_ready ? "documents " + s(d.documents_ready, 40).toLowerCase() : ""].filter(Boolean).join(", ");
    return { hot: !young, mql: !young, summary: summary.slice(0, 500), answers, campaign: "finance", followUp: date };
  }
  if (type === "finance_interest" || type === "callback_request") return young ? {} : { hot: true };
  if (type === "readiness_score") return Number(d.score) >= 60 && !young ? { hot: true, summary: "Readiness score " + Number(d.score) + (d.band ? " (" + s(d.band, 30) + ")" : "") } : {};
  return {};
}

// The campaign code of the post or ad that brought the visitor (a utm_campaign such as C031, kept by site/config.js),
// so the MQL Tracker credits that post with the lead
export function postCode(d) {
  const c = String((d && d.ad_source && d.ad_source.campaign) || "").trim();
  return /^C\d{3,}$/i.test(c) ? c.toUpperCase() : "";
}

function trackerBase(type, d) {
  if (type !== "community_join" && type !== "meetup_rsvp") return leadIntent(type, d);
  const s = d.signals && typeof d.signals === "object" ? d.signals : {};
  const str = (v) => String(v == null ? "" : v).slice(0, 60);
  const answers = { product: str(s.product || d.product), countries: str(s.countries), nextOrder: str(s.nextOrder), pays: str(s.pays), tin: str(s.tin), based: str(s.based || d.region) };
  const size = str(s.size);
  const importing = !!answers.countries && answers.countries !== "Not yet importing" && answers.product !== "Not yet";
  const soon = answers.nextOrder === "This month" || answers.nextOrder === "In 1 to 3 months";
  const big = !!size && size !== "Under TZS 10M";
  const parts = Object.entries({ ...answers, size }).filter(([, v]) => v).map(([k, v]) => k + ": " + v);
  const community = type === "community_join";
  return { platform: community ? "Ramani community" : "Meetup", touch: community ? "Waitlist" : "Meetup booking",
    notes: [community ? "Waitlist" : "Meetup seat", ...parts].join("; ").slice(0, 400), answers, hot: importing && soon && big };
}

function badData(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return "data_not_object";
  let nodes = 0;
  const check = (v, depth) => {
    if (++nodes > 800) return "too_much_data";
    if (v === null || typeof v === "boolean") return null;
    if (typeof v === "number") return Number.isFinite(v) ? null : "bad_number";
    if (typeof v === "string") return v.length > 2000 ? "field_too_long" : null;
    if (depth >= 3) return "too_deep";
    if (Array.isArray(v)) {
      if (v.length > 100) return "list_too_long";
      for (const x of v) { const e = check(x, depth + 1); if (e) return e; }
      return null;
    }
    if (typeof v === "object") {
      const keys = Object.keys(v);
      if (keys.length > 60) return "too_many_fields";
      for (const k of keys) {
        if (k.length > 60 || !/^[A-Za-z0-9_.\-]+$/.test(k)) return "bad_field_name";
        const e = check(v[k], depth + 1); if (e) return e;
      }
      return null;
    }
    return "bad_value";
  };
  return check(d, 0);
}

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const id = (p) => p + crypto.randomUUID().replace(/-/g, "").slice(0, 16);

// Health check: GET /api/lead says whether the Turnstile bot check is switched on (never shows the key).
export async function onRequestGet({ env }) {
  return json({ ok: true, bot_check: env.TURNSTILE_SECRET ? "on" : "off" });
}

export async function onRequestPost({ request, env, waitUntil }) {
  let body;
  try { const t = await request.text(); if (t.length > 20000) return json({ ok:false, error:"too_large" }, 413); body = JSON.parse(t); }
  catch { return json({ ok:false, error:"bad_json" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok:false, error:"bad_body" }, 400);
  const type = String(body.type || "").slice(0, 40), d = body.data && typeof body.data === "object" ? body.data : {};
  if (!ALLOWED.has(type)) return json({ ok:false, error:"unknown_type" }, 400);
  const invalid = badData(d); if (invalid) return json({ ok:false, error: invalid }, 400);
  // Bot check (Cloudflare Turnstile) once TURNSTILE_SECRET is set: stops fake sign ups and SMS pumping.
  if (!(await turnstileOk(request, env, body.turnstile))) return json({ ok:false, error:"bot_check_failed" }, 403);

  const third = !!THIRD[type];
  const em = third ? null : email(d.email);
  const ph = third ? phone(THIRD[type].map(f => d[f]).find(Boolean)) : phone(d.phone || d.whatsapp);
  if (!em && !ph) return json({ ok:false, error:"no_contact" }, 400);
  const name = String((third ? (d.client || d.customer) : d.name) || "").slice(0, 120) || null;
  const now = new Date().toISOString(), page = String(body.page || "").slice(0, 120);
  // Phone codes (lib/verify.js). While PHONE_OTP is on, a number counts as the visitor's own only with a valid token for it
  // ("vt", from /api/verify/check). An unproven number is still saved as a lead, but gets no SMS, no SMS consent, and its
  // answers only fill empty profile fields. While PHONE_OTP is off every number counts as proven, as before.
  const otp = otpOn(env), verified = !otp || (!!ph && !third && (await tokenFor(env, body.vt, ph)));

  // 1. Find the person by email and by phone. If the email and the phone belong to two
  //    records (someone first gave only a phone, later only an email), merge them into one.
  const byEmail = em ? await env.DB.prepare("SELECT id FROM people WHERE email = ?1").bind(em).first() : null;
  const byPhone = ph ? await env.DB.prepare("SELECT id FROM people WHERE phone = ?1").bind(ph).first() : null;
  let pid = (byEmail || byPhone || {}).id, status = "existing";
  if (byEmail && byPhone && byEmail.id !== byPhone.id) {
    const keep = byEmail.id, drop = byPhone.id;
    await env.DB.batch([
      env.DB.prepare("UPDATE OR IGNORE submissions SET person_id = ?1 WHERE person_id = ?2").bind(keep, drop),
      env.DB.prepare("DELETE FROM submissions WHERE person_id = ?1").bind(drop),   // repeats of actions the kept record already has
      env.DB.prepare("UPDATE people SET first_seen = MIN(first_seen, (SELECT first_seen FROM people WHERE id = ?2)), referred = MAX(referred, (SELECT referred FROM people WHERE id = ?2)) WHERE id = ?1").bind(keep, drop),
      env.DB.prepare("DELETE FROM people WHERE id = ?1").bind(drop),
    ]);
  }
  if (!pid) {
    pid = id("p_");
    const r = await env.DB.prepare("INSERT OR IGNORE INTO people (id, name, email, phone, referred, first_type, first_page, first_seen, last_seen) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)")
      .bind(pid, name, em, ph, third ? 1 : 0, type, page, now).run();
    if (r.meta.changes) status = "new";
    else { // two requests raced for the same person
      const again = await env.DB.prepare("SELECT id FROM people WHERE (email = ?1 AND ?1 IS NOT NULL) OR (phone = ?2 AND ?2 IS NOT NULL) LIMIT 1").bind(em, ph).first();
      if (!again) return json({ ok:false, error:"store_failed" }, 500);
      pid = again.id;
    }
  }

  // 2. Fill in details we did not have yet and update last seen.
  await env.DB.prepare("UPDATE people SET name = COALESCE(name, ?2), email = COALESCE(email, ?3), phone = COALESCE(phone, ?4), last_seen = ?5 WHERE id = ?1")
    .bind(pid, name, em, ph, now).run();
  const person = { id: pid };

  // 3. Store the action. A repeat of a one time action is ignored by the unique index.
  const once = third ? "1" : ONCE[type];
  const action = once ? (once === "item" ? `${type}:${String(d.item || "").slice(0, 60)}` : type) : null;
  const r = await env.DB.prepare("INSERT OR IGNORE INTO submissions (id, person_id, type, action_key, page, received_at, data) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(id("s_"), person.id, type, action, page, now, JSON.stringify(body).slice(0, 20000)).run();
  const duplicate = r.meta.changes === 0;
  d._page = page.replace(/\.html$/, "").replace(/[^a-z0-9-]/gi, "").slice(0, 80); // the results email and SMS link to this page on our own site
  // Email preferences (needs schema_v3.sql): consent, language and region, then the automatic email for this action.
  try {
    const lang = d.language === "sw" ? "sw" : null, region = d.region ? String(d.region).slice(0, 40) : null;
    await env.DB.prepare("UPDATE people SET email_consent = CASE WHEN ?2 = 1 AND email IS NOT NULL THEN 1 ELSE email_consent END, lang = COALESCE(?3, lang), region = COALESCE(?4, region) WHERE id = ?1")
      .bind(person.id, d.marketing_consent === true && !third ? 1 : 0, lang, region).run();
    // Marketing SMS consent (schema_v9.sql): a ticked box on a form that took their phone number.
    // With phone codes on, only a proven number; an unproven one gets consent later if the visitor proves it (functions/api/verify/check.js).
    if (d.marketing_consent === true && !third && ph && verified) await env.DB.prepare("UPDATE people SET sms_consent = 1 WHERE id = ?1 AND opt_out = 0").bind(person.id).run().catch(() => {});
    if (otp && verified && ph) await env.DB.prepare("UPDATE people SET phone_verified_at = COALESCE(phone_verified_at, ?2) WHERE id = ?1").bind(person.id, now).run().catch(() => {});
    const mail = !duplicate && !third && autoEmail(env, type, d, lang || "en");
    if (mail) {
      const send = (async () => {
        const p = await env.DB.prepare("SELECT id, name, email, lang, email_consent, email_opt_out, email_status FROM people WHERE id = ?1").bind(person.id).first();
        const res = await sendToPerson(env, p, { ...mail, tags: [["auto", type]] }).catch((e) => ({ error: e.message }));
        if (res.sent || res.error) await env.DB.prepare("INSERT INTO email_sends (id, person_id, kind, status, at, message_id, error) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
          .bind(id("es_"), person.id, mail.kind, res.sent ? "sent" : "failed", new Date().toISOString(), res.message_id || null, res.error || null).run();
      })();
      if (waitUntil) waitUntil(send); else await send;
    }
  } catch {}
  // The importer profile (schema_v9.sql): read what this action tells us (tool inputs, form answers) into the ten profile fields.
  // Referrals describe someone else's client, so they are skipped.
  // Unproven contact details only fill gaps, so typing someone else's number cannot rewrite what we know about them.
  if (!third) { try { await applyFacts(env, person.id, fromSubmission(type, d), now, { fillOnly: !verified }); } catch {} }

  // Confirmation SMS by Ghala for the actions we promise by SMS (alerts, reminders, estimates, call backs). See lib/autosms.js.
  if (!third) {
    const sms = autoSms(env, core, { type, data: d, personId: person.id, duplicate, verified }).catch(() => {});
    if (waitUntil) waitUntil(sms); else await sms;
  }
  let mq = null;
  if (!duplicate) {
    try {
      const m = core.mqlScore(await activity(env, person.id));
      mq = m;
      await env.DB.prepare("UPDATE people SET mql_score = ?2, stage = CASE WHEN stage = 'lead' AND ?3 = 1 THEN 'MQL' ELSE stage END WHERE id = ?1").bind(person.id, m.score, m.mql ? 1 : 0).run();
      if (m.mql) await assignAndHandOff(env, person.id); // a new MQL gets a BDM straight away (BDMS setting) and, when SEMACALL_PUSH is on, goes into SemaCall under that BDM
    } catch {} // before schema_v2.sql is run there is no score column; the lead is still saved
  }

  // Copy the person to the MQL Tracker sheet: Prospects, and Leads when they are an MQL (lib/tracker.js).
  // The company name comes with it, so the sheet knows the business even before they write on WhatsApp.
  // Partner tools sign ups go to the Partners tab instead, and referred clients to Leads, credited to the partner.
  const partner = third ? referralFromForm(type, d, ph) : partnerFromForm(type, d, name, ph, em);
  if (partner) {
    const t = toTracker(env, { ...partner, page }).catch(() => {});
    if (waitUntil) waitUntil(t); else await t;
  } else if (!third) {
    const business = String(d.business || d.company || "").slice(0, 120);
    const extra = trackerExtra(type, d);
    const t = toTracker(env, { name, business, phone: ph, email: em, type, page, consent: d.marketing_consent === true, score: mq ? mq.score : null, ...extra, code: postCode(d), mql: !!(mq && mq.mql) || extra.mql === true }).catch(() => {});
    if (waitUntil) waitUntil(t); else await t;
  }

  return json({ ok:true, duplicate, person_id: person.id, person_status: status });
}

export const onRequest = () => json({ ok:false, error:"method_not_allowed" }, 405);
