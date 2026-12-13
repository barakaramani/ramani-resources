// Site settings for the live and preview sites. Forms post to the Cloudflare functions in /functions.
window.RAMANI = window.RAMANI || {};
RAMANI.endpoint = "/api/lead";          // every form: leads, one record per person
RAMANI.brainEndpoint = "/api/uliza";    // Uliza Ramani on the Claude API (falls back to quick answers if not set up)
RAMANI.applyUrl = "https://www.ramani.io/apply/start";
RAMANI.contactUrl = "https://www.ramani.io/contact";
RAMANI.privacyUrl = "https://www.ramani.io/privacy-policy";

// Cloudflare Turnstile: a free, invisible bot check on every form and on Uliza Ramani, so bots cannot fill
// the leads list or burn SMS credit. Real visitors see nothing; a doubtful one gets a quick tick box.
// The site key below is public. The secret key lives only in Cloudflare (TURNSTILE_SECRET).
RAMANI.turnstileSiteKey = "0x4AAAAAAGQRZBKSEnEewVKg";
(function () {
  var KEY = RAMANI.turnstileSiteKey;
  if (!KEY || !window.fetch || !window.Promise) return;
  var ready = null, wid = null, box = null, tok = null, tokAt = 0, waiters = [];
  function load() {
    if (ready) return ready;
    ready = new Promise(function (res) {
      window.__rgTurnstile = function () { res(true); };
      var s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=__rgTurnstile&render=explicit";
      s.async = true; s.defer = true; s.onerror = function () { res(false); };
      document.head.appendChild(s);
    });
    return ready;
  }
  function settle(t) { var w = waiters; waiters = []; w.forEach(function (f) { f(t); }); }
  function mount() {
    if (wid !== null || !window.turnstile || !document.body) return;
    box = document.createElement("div");
    box.id = "rg-turnstile";
    box.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483000";
    document.body.appendChild(box);
    wid = window.turnstile.render(box, {
      sitekey: KEY, appearance: "interaction-only", execution: "execute",
      callback: function (t) { tok = t; tokAt = Date.now(); settle(t); setTimeout(function () { if (box) box.style.display = "none"; }, 1500); },
      "error-callback": function () { settle(""); return true; },
      "expired-callback": function () { tok = null; }
    });
  }
  function run() { try { if (box) box.style.display = ""; window.turnstile.reset(wid); window.turnstile.execute(wid); } catch (e) { settle(""); } }
  function fresh() { return tok && Date.now() - tokAt < 270000; }
  function warm() { load().then(function (ok) { if (!ok) return; mount(); if (wid !== null && !fresh()) run(); }); }
  // A token for one request: the one fetched in the background if still fresh, otherwise a new one (max 10 s).
  function token() {
    return load().then(function (ok) {
      if (!ok) return "";
      mount(); if (wid === null) return "";
      if (fresh()) { var t = tok; tok = null; setTimeout(warm, 0); return t; }
      return new Promise(function (res) {
        var done = false, fin = function (t) { if (!done) { done = true; res(t || ""); } };
        waiters.push(fin); run(); setTimeout(function () { fin(""); }, 10000);
      }).then(function (t) { tok = null; setTimeout(warm, 0); return t; });
    });
  }
  // Start in the background the first time someone touches a form or Uliza.
  var started = false;
  function start() { if (started) return; started = true; warm(); }
  document.addEventListener("focusin", start, true);
  document.addEventListener("pointerdown", start, true);
  // Add the token to form and Uliza requests without changing each page.
  var plain = window.fetch;
  window.fetch = function (u, o) {
    try {
      var url = typeof u === "string" ? u : (u && u.url) || "";
      var path = url.indexOf(location.origin) === 0 ? url.slice(location.origin.length) : url;
      if (o && String(o.method || "").toUpperCase() === "POST" && typeof o.body === "string" &&
          (path === RAMANI.endpoint || path === RAMANI.brainEndpoint || path === "/api/c/auth/start" || path === "/api/verify/start")) {
        return token().then(function (t) {
          var b; try { b = JSON.parse(o.body); } catch (e) { return plain.call(window, u, o); }
          if (t) b.turnstile = t;
          var o2 = {}; for (var k in o) o2[k] = o[k]; o2.body = JSON.stringify(b);
          return plain.call(window, u, o2);
        });
      }
    } catch (e) {}
    return plain.apply(window, arguments);
  };
})();

// Importer insights. Two small additions to every form post, without changing each page:
//  1. tool_context: what the visitor typed into the tool on this page (product, origin, order value and so on),
//     so a lead carries its trade route and product, not just a name and phone. Contact fields are never read here.
//  2. Uliza Ramani questions carry the visitor's own phone or email when they already left it on a Ramani form,
//     so a BDM can see what they asked. Nothing is sent for visitors we do not know.
// It also loads /insights.js, the one tap profile question (one short question per visit, never a long form).
(function () {
  if (!window.fetch || !window.JSON) return;
  var SKIP_KEY = /name|phone|email|mail|simu|jina|whatsapp|tin\b|nida|password|card|account|otp|code/;
  // Only fields the visitor changed themselves count: example values a tool starts with are not the visitor's data.
  var touched = typeof WeakSet === "function" ? new WeakSet() : null;
  function mark(e) { if (touched && e.isTrusted && e.target && e.target.tagName) touched.add(e.target); }
  document.addEventListener("input", mark, true); document.addEventListener("change", mark, true);
  function labelOf(e) {
    var t = "";
    try {
      if (e.labels && e.labels[0]) { var c = e.labels[0].cloneNode(true); [].forEach.call(c.querySelectorAll("input,select,textarea,option"), function (x) { x.remove(); }); t = c.textContent; }
      if (!t) t = e.getAttribute("aria-label") || e.getAttribute("placeholder") || e.name || e.id || "";
    } catch (x) {}
    return String(t).replace(/\s+/g, " ").replace(/\*/g, "").trim().slice(0, 60);
  }
  function context() {
    try {
      var root = document.querySelector("main") || document.body, els = root.querySelectorAll("input,select,textarea"), out = {}, n = 0;
      for (var i = 0; i < els.length && n < 30; i++) {
        var e = els[i], ty = String(e.type || "").toLowerCase();
        if (e.disabled || /hidden|password|email|tel|file|submit|button|reset|search/.test(ty)) continue;
        if (!touched || !touched.has(e)) continue;
        if ((ty === "checkbox" || ty === "radio") && !e.checked) continue;
        if (e.closest && e.closest(".lg-back,.sm-back,#rg-q,[data-noctx],[role=dialog]")) continue;
        if (e.form && e.form.querySelector("input[type=tel],input[type=email]")) continue; // a contact form, not a tool
        var lab = labelOf(e), key = String((ty === "radio" ? e.name : e.id || e.name) || lab).toLowerCase().replace(/[^a-z0-9_.-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50);
        if (!key || SKIP_KEY.test(key + " " + lab.toLowerCase())) continue;
        var v = e.tagName === "SELECT" ? (e.options[e.selectedIndex] ? e.options[e.selectedIndex].text + " [" + e.value + "]" : e.value)
          : (ty === "checkbox" || ty === "radio") ? (lab || e.value) : e.value;
        v = String(v == null ? "" : v).replace(/\s+/g, " ").trim(); if (!v) continue;
        if (out[key]) key = (key + "_" + n).slice(0, 58);
        out[key] = (lab && ty !== "radio" && ty !== "checkbox" ? lab + ": " : (ty === "radio" ? (e.name || "choice") + ": " : "")) + v.slice(0, 100); n++;
      }
      return n ? { page: (location.pathname.split("/").pop() || "index").slice(0, 80), fields: out } : null;
    } catch (x) { return null; }
  }
  RAMANI.toolContext = context;
  var inner = window.fetch;
  window.fetch = function (u, o) {
    try {
      var url = typeof u === "string" ? u : (u && u.url) || "";
      var path = url.indexOf(location.origin) === 0 ? url.slice(location.origin.length) : url;
      if (o && String(o.method || "").toUpperCase() === "POST" && typeof o.body === "string" && (path === RAMANI.endpoint || path === RAMANI.brainEndpoint)) {
        var b = JSON.parse(o.body), changed = false;
        if (path === RAMANI.endpoint && b && b.data && typeof b.data === "object" && !b.data.tool_context && !/^(newsletter|semacall_|call_logged|profile_answer)/.test(b.type || "")) {
          var c = context(); if (c) { b.data.tool_context = c; changed = true; }
        }
        if (path === RAMANI.brainEndpoint && b && !b.me) {
          var me = RAMANI.people && RAMANI.people.me && RAMANI.people.me();
          if (me && (me.phone || me.email)) { b.me = { phone: me.phone || "", email: me.email || "" }; changed = true; }
        }
        if (changed) { var s = JSON.stringify(b); if (s.length < 18000) { var o2 = {}; for (var k in o) o2[k] = o[k]; o2.body = s; return inner.call(window, u, o2); } }
      }
    } catch (x) {}
    return inner.apply(window, arguments);
  };
  if (!/sales-desk|admin|learn-admin/.test(location.pathname)) {
    var go = function () { var s = document.createElement("script"); s.src = "/insights.js"; s.defer = true; document.head.appendChild(s); };
    if (document.head) go(); else document.addEventListener("DOMContentLoaded", go);
  }
})();

// Remembered visitor and phone codes.
//  1. Forget after 30 days: the name, phone and email a visitor typed are kept in this browser so forms fill themselves.
//     If no form was used here for 30 days they are cleared, so the next person on a shared computer does not see them.
//     RAMANI.forgetMe() clears them at once; it is behind the "Not you?" links.
//  2. Phone codes (only while the site says they are on, GET /api/verify): when a form would make us text a number
//     (an alert, a reminder, "text me my results", a call back, or the SMS consent box), the visitor is asked once to
//     confirm the number with a 4 digit SMS code. The form itself is never held back: it is saved straight away, and
//     its SMS goes out as soon as the code is right (functions/api/verify/check.js). The code gives this browser a
//     token for that number for 30 days ("vt"), sent with later forms so they are not asked again.
(function () {
  if (!window.fetch || !window.JSON) return;
  var KEYS = ["ramani_me", "ramani_people", "ramani_lead_v1", "ramani_profile", "ramani_vt"], SEEN = "ramani_seen", DAY = 864e5;
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function lsPut(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  RAMANI.forgetMe = function () {
    KEYS.forEach(function (k) { lsPut(k, null); }); lsPut(SEEN, null);
    try { if (RAMANI.people && RAMANI.people.clear) RAMANI.people.clear(); } catch (e) {}
    try { if (window.LEADGATE_API && window.LEADGATE_API.setLead) window.LEADGATE_API.setLead(null); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent("ramani-forgot")); } catch (e) {}
  };
  (function () {
    var seen = Number(lsGet(SEEN)) || 0, known = lsGet("ramani_me") || lsGet("ramani_lead_v1");
    if (!known) return;
    if (!seen) lsPut(SEEN, Date.now()); else if (Date.now() - seen > 30 * DAY) RAMANI.forgetMe();
  })();

  // "Not you?" on the "Send me this" box, shown when it opens already filled in with someone's details.
  function notYou() {
    var f = document.getElementById("sm-f"); if (!f || document.getElementById("sm-notyou")) return;
    var a = document.createElement("button"); a.type = "button"; a.id = "sm-notyou";
    a.textContent = "Not you? Clear these details";
    a.style.cssText = "justify-self:start;background:none;border:0;padding:2px 0;color:var(--muted,#4B5563);font:600 13px var(--sans,system-ui,sans-serif);text-decoration:underline;cursor:pointer";
    a.addEventListener("click", function () {
      RAMANI.forgetMe();
      ["sm-email", "sm-phone"].forEach(function (id) { var i = document.getElementById(id); if (i) i.value = ""; });
      var mk = document.getElementById("sm-mk"); if (mk) mk.checked = false;
      a.hidden = true; var i = document.getElementById("sm-email"); if (i && !i.closest("[hidden]")) i.focus(); else if ((i = document.getElementById("sm-phone"))) i.focus();
    });
    var pn = f.querySelector(".sm-pn"); f.insertBefore(a, pn || f.firstChild);
    var back = f.closest(".sm-back") || f.parentNode;
    var upd = function () { var e = document.getElementById("sm-email"), p = document.getElementById("sm-phone"); a.hidden = !((e && e.value) || (p && p.value)); };
    upd(); if (window.MutationObserver && back) new MutationObserver(upd).observe(back, { attributes: true, attributeFilter: ["hidden"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(notYou, 0); }); else setTimeout(notYou, 0);
  window.addEventListener("load", notYou);

  // ---------- phone codes ----------
  var SMS_TYPES = { callback_request: 1, finance_interest: 1, result_export: 1, rate_alert: 1, trip_alerts: 1, freedays_alert: 1, demurrage_alert: 1, repay_reminder: 1, season_alert: 1, import_plan: 1 };
  var THIRD = { agent_referral: 1, bank_referral: 1 };
  function norm(p) {
    p = String(p || "").replace(/[^\d+]/g, ""); if (p[0] === "+") p = p.slice(1); if (p.indexOf("00") === 0) p = p.slice(2);
    if (/^0[67]\d{8}$/.test(p)) p = "255" + p.slice(1); else if (/^[67]\d{8}$/.test(p)) p = "255" + p;
    return /^\d{9,15}$/.test(p) ? "+" + p : null;
  }
  function tokenFor(ph) {
    var all = lsGet("ramani_vt") || {}, t = all[ph]; if (!t) return null;
    var m = /^v1\.(\d+)\.(\d+)\./.exec(t); if (!m || Number(m[2]) * 1000 < Date.now() + 60e3) return null;
    return t;
  }
  function keepToken(ph, t) { var all = lsGet("ramani_vt") || {}; all[ph] = t; lsPut("ramani_vt", all); }
  var status = null;
  function otpOn() {
    if (status) return status;
    var c = null; try { c = sessionStorage.getItem("ramani_otp_on"); } catch (e) {}
    if (c === "1" || c === "0") return (status = Promise.resolve(c === "1"));
    return (status = inner("/api/verify", { method: "GET" }).then(function (r) { return r.ok ? r.json() : { on: false }; }).then(function (j) {
      var on = !!(j && j.on); try { sessionStorage.setItem("ramani_otp_on", on ? "1" : "0"); } catch (e) {} return on;
    }, function () { return false; }));
  }
  function sw() { try { return localStorage.getItem("rg_lang") === "sw"; } catch (e) { return false; } }
  var MSG = {
    title: ["Confirm your number", "Thibitisha namba yako"],
    why: ["We will text a 4 digit code to {p}. Confirming it lets us send your SMS, and stops anyone else using your number.", "Tutatuma namba ya tarakimu 4 kwa SMS kwenda {p}. Ukiithibitisha tutakutumia SMS yako, na hakuna mwingine atakayetumia namba yako."],
    send: ["Send code", "Tuma namba"], later: ["Not now", "Sio sasa"],
    enter: ["Enter the 4 digit code we sent to {p}.", "Weka namba ya tarakimu 4 tuliyotuma kwenda {p}."],
    code: ["Code", "Namba"], check: ["Confirm", "Thibitisha"], again: ["Send a new code", "Tuma namba mpya"],
    ok: ["Number confirmed. Your SMS is on its way.", "Namba imethibitishwa. SMS yako inakuja."],
    wrong_code: ["That code is not right. Check the SMS and try again.", "Namba si sahihi. Angalia SMS ujaribu tena."],
    expired: ["That code has expired. Send a new one.", "Namba imeisha muda. Omba mpya."],
    too_many_tries: ["Too many tries. Send a new code.", "Umejaribu mara nyingi. Omba namba mpya."],
    too_many_codes: ["Too many codes for this number today. You can still use the site; we will not text you until it is confirmed.", "Namba nyingi mno leo. Unaweza kuendelea kutumia tovuti; hatutatuma SMS hadi namba ithibitishwe."],
    daily_budget: ["We cannot send codes right now. Please try again later.", "Hatuwezi kutuma namba sasa hivi. Jaribu tena baadaye."],
    wait: ["Please wait a few seconds before asking for a new code.", "Subiri sekunde chache kabla ya kuomba namba mpya."],
    other: ["Something went wrong. Please try again.", "Kuna tatizo. Jaribu tena."]
  };
  function t(k, ph) { var m = MSG[k] || MSG.other; return m[sw() ? 1 : 0].replace("{p}", ph || ""); }

  var open = false;
  function ask(ph) {
    if (open || !document.body) return;
    try { if (sessionStorage.getItem("ramani_vt_skip_" + ph)) return; } catch (e) {}
    open = true;
    var last = document.activeElement;
    var back = document.createElement("div"); back.id = "rg-otp"; back.setAttribute("data-noi18n", "");
    back.style.cssText = "position:fixed;inset:0;z-index:2147482000;background:rgba(8,20,10,.55);display:grid;place-items:center;padding:16px";
    var box = document.createElement("div"); box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-labelledby", "rg-otp-t");
    box.style.cssText = "width:min(400px,100%);background:#fff;color:#1F2937;border-radius:16px;padding:20px;box-shadow:0 24px 60px rgba(0,0,0,.3);font:400 15px/1.45 Inter,system-ui,sans-serif;display:grid;gap:12px";
    var h = document.createElement("h2"); h.id = "rg-otp-t"; h.style.cssText = "margin:0;font-size:19px;line-height:1.25"; h.textContent = t("title");
    var p = document.createElement("p"); p.style.cssText = "margin:0;color:#4B5563"; p.textContent = t("why", ph);
    var lab = document.createElement("label"); lab.style.cssText = "display:grid;gap:5px;font-weight:600;font-size:14px"; lab.hidden = true;
    var lt = document.createElement("span"); lt.textContent = t("code");
    var inp = document.createElement("input"); inp.type = "text"; inp.inputMode = "numeric"; inp.autocomplete = "one-time-code"; inp.maxLength = 4; inp.pattern = "[0-9]*";
    inp.style.cssText = "font:600 22px/1 ui-monospace,monospace;letter-spacing:.4em;text-align:center;border:1px solid #C9D2E3;border-radius:10px;padding:10px 12px;width:100%;box-sizing:border-box";
    lab.appendChild(lt); lab.appendChild(inp);
    var err = document.createElement("p"); err.setAttribute("aria-live", "polite"); err.style.cssText = "margin:0;min-height:1em;color:#B42318;font-size:13px";
    var row = document.createElement("div"); row.style.cssText = "display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap";
    var no = document.createElement("button"); no.type = "button"; no.textContent = t("later");
    no.style.cssText = "background:none;border:0;color:#4B5563;font:600 14px Inter,system-ui,sans-serif;cursor:pointer;padding:6px 0;text-decoration:underline";
    var again = document.createElement("button"); again.type = "button"; again.textContent = t("again"); again.hidden = true;
    again.style.cssText = no.style.cssText;
    var go = document.createElement("button"); go.type = "button"; go.textContent = t("send");
    go.style.cssText = "background:var(--brand,#1E7B3A);color:var(--brand-ink,#fff);font:700 15px Inter,system-ui,sans-serif;border:0;border-radius:10px;padding:12px 18px;cursor:pointer";
    var left = document.createElement("div"); left.style.cssText = "display:flex;gap:14px"; left.appendChild(no); left.appendChild(again);
    row.appendChild(left); row.appendChild(go);
    box.appendChild(h); box.appendChild(p); box.appendChild(lab); box.appendChild(err); box.appendChild(row);
    back.appendChild(box); document.body.appendChild(back); go.focus();

    var stage = "start", busy = false;
    function close(skip) {
      if (skip) { try { sessionStorage.setItem("ramani_vt_skip_" + ph, "1"); } catch (e) {} if (window.rtrack) window.rtrack("phone_code_skipped", {}); }
      back.remove(); open = false; if (last && last.focus) try { last.focus(); } catch (e) {}
    }
    function post(path, body) {
      return window.fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return { ok: false }; }); }, function () { return { ok: false }; });
    }
    function send() {
      busy = true; go.disabled = true; again.disabled = true; err.textContent = "";
      post("/api/verify/start", { phone: ph }).then(function (j) {
        busy = false; go.disabled = false; again.disabled = false;
        if (j && j.ok) {
          stage = "check"; p.textContent = t("enter", ph); lab.hidden = false; go.textContent = t("check"); again.hidden = true;
          setTimeout(function () { if (stage === "check") again.hidden = false; }, 30000); inp.value = ""; inp.focus();
          if (window.rtrack) window.rtrack("phone_code_sent", {});
        } else { err.textContent = t(j && j.error); if (j && (j.error === "too_many_codes" || j.error === "daily_budget")) go.disabled = true; }
      });
    }
    function check() {
      var code = inp.value.replace(/\D/g, ""); if (code.length !== 4) { err.textContent = t("wrong_code"); inp.focus(); return; }
      busy = true; go.disabled = true; err.textContent = "";
      post("/api/verify/check", { phone: ph, code: code }).then(function (j) {
        busy = false; go.disabled = false;
        if (j && j.ok && j.token) {
          keepToken(ph, j.token); lab.hidden = true; row.hidden = true; h.textContent = t("ok"); p.textContent = "";
          if (window.rtrack) window.rtrack("phone_verified", {});
          setTimeout(function () { close(false); }, 2200);
        } else {
          err.textContent = t(j && j.error);
          if (j && (j.error === "expired" || j.error === "too_many_tries")) { again.hidden = false; inp.value = ""; }
          inp.focus();
        }
      });
    }
    go.addEventListener("click", function () { if (busy) return; if (stage === "start") send(); else check(); });
    again.addEventListener("click", function () { if (!busy) send(); });
    no.addEventListener("click", function () { close(true); });
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go.click(); } });
    inp.addEventListener("input", function () { inp.value = inp.value.replace(/\D/g, "").slice(0, 4); if (inp.value.length === 4 && !busy) check(); });
    back.addEventListener("keydown", function (e) { if (e.key === "Escape") close(true); });
  }

  var inner = window.fetch;
  window.fetch = function (u, o) {
    try {
      var url = typeof u === "string" ? u : (u && u.url) || "";
      var path = url.indexOf(location.origin) === 0 ? url.slice(location.origin.length) : url;
      if (path === RAMANI.endpoint && o && String(o.method || "").toUpperCase() === "POST" && typeof o.body === "string") {
        var b = JSON.parse(o.body), d = (b && b.data) || {};
        lsPut(SEEN, Date.now()); // a form was used: the 30 days start again
        var ph = !THIRD[b.type] && norm(d.phone || d.whatsapp);
        var texts = ph && (SMS_TYPES[b.type] || d.marketing_consent === true) && !(b.type === "result_export" && d.channel && d.channel !== "sms");
        if (ph) {
          var vt = tokenFor(ph);
          if (vt) { b.vt = vt; var o2 = {}; for (var k in o) o2[k] = o[k]; o2.body = JSON.stringify(b); return inner.call(window, u, o2); }
          if (texts) otpOn().then(function (on) { if (on) setTimeout(function () { ask(ph); }, 300); });
        }
      }
    } catch (x) {}
    return inner.apply(window, arguments);
  };
})();

// Ads: where a visitor first came from (utm tags on a Facebook, Instagram or Google ad link, Meta's fbclid or Google's
// gclid), kept in this browser for 30 days and sent with every form, so the MQL Tracker shows "Facebook ad", "Instagram ad"
// or "Google ad" for them. Google Ads needs no utm: auto tagging adds gclid (or gbraid, wbraid) to the link by itself.
// Set the ad's URL parameters in Ads Manager to: utm_source={{site_source_name}}&utm_medium=paid&utm_campaign={{campaign.name}}
(function () {
  if (!window.fetch || !window.JSON) return;
  var KEY = "ramani_src", DAY = 864e5;
  function get() { try { var v = JSON.parse(localStorage.getItem(KEY) || "null"); return v && Date.now() - v.at < 30 * DAY ? v : null; } catch (e) { return null; } }
  try {
    var q = new URLSearchParams(location.search), src = q.get("utm_source"), fb = q.get("fbclid"), g = q.get("gclid") || q.get("gbraid") || q.get("wbraid");
    if (src || fb || g) {
      var v = { source: String(src || "").slice(0, 40), medium: String(q.get("utm_medium") || "").slice(0, 40), campaign: String(q.get("utm_campaign") || "").slice(0, 80),
        content: String(q.get("utm_content") || "").slice(0, 80), fb: !!fb, g: !!g, page: (location.pathname.split("/").pop() || "index").slice(0, 80), at: Date.now() };
      localStorage.setItem(KEY, JSON.stringify(v));
    }
  } catch (e) {}
  var inner = window.fetch;
  window.fetch = function (u, o) {
    try {
      var url = typeof u === "string" ? u : (u && u.url) || "";
      var path = url.indexOf(location.origin) === 0 ? url.slice(location.origin.length) : url;
      var s = get();
      if (s && path === RAMANI.endpoint && o && String(o.method || "").toUpperCase() === "POST" && typeof o.body === "string") {
        var b = JSON.parse(o.body);
        if (b && b.data && typeof b.data === "object" && !b.data.ad_source) {
          b.data.ad_source = { source: s.source, medium: s.medium, campaign: s.campaign, content: s.content, fb: s.fb, g: s.g === true, page: s.page };
          var t = JSON.stringify(b); if (t.length < 18000) { var o2 = {}; for (var k in o) o2[k] = o[k]; o2.body = t; return inner.call(window, u, o2); }
        }
      }
    } catch (x) {}
    return inner.apply(window, arguments);
  };
})();

// Partner referrals (the bank and clearing agent tools): the person referring is the one who filled in the partner gate on
// the page, so their contact goes with the referral and the MQL Tracker credits the client to them as a partner.
(function () {
  if (!window.fetch || !window.JSON) return;
  var inner = window.fetch;
  function val(id) { var el = document.getElementById(id); return el && el.value ? String(el.value).trim() : ""; }
  window.fetch = function (u, o) {
    try {
      var url = typeof u === "string" ? u : (u && u.url) || "";
      var path = url.indexOf(location.origin) === 0 ? url.slice(location.origin.length) : url;
      if (window.RAMANI && path === RAMANI.endpoint && o && String(o.method || "").toUpperCase() === "POST" && typeof o.body === "string") {
        var b = JSON.parse(o.body);
        if (b && /^(bank|agent)_referral$/.test(b.type || "") && b.data && typeof b.data === "object" && !b.data.referrer) {
          var me = {}; try { me = (RAMANI.people && RAMANI.people.me && RAMANI.people.me()) || {}; } catch (e) {}
          var inst = val("g-inst"); if (inst === "__other") inst = val("g-other");
          var r = { name: val("g-name") || me.name || "", phone: val("g-phone") || me.phone || "", email: val("g-email") || me.email || "",
            company: inst || val("g-co") || me.business || "", role: val("g-role") };
          if (r.phone || r.email) {
            b.data.referrer = r;
            var t = JSON.stringify(b);
            if (t.length < 18000) { var o2 = {}; for (var k in o) o2[k] = o[k]; o2.body = t; return inner.call(window, u, o2); }
          }
        }
      }
    } catch (x) {}
    return inner.apply(window, arguments);
  };
})();

// WhatsApp links say where they came from: the page, and the campaign code of the post or ad that brought the visitor
// (a utm_campaign such as C031, kept by the ads block below), go at the end of the message. The MQL Tracker then credits
// that page and that post with the lead. Partner links, referral links and "Get it on WhatsApp" codes are left as they are.
(function () {
  var page = (location.pathname.split("/").pop() || "index").replace(/\.html$/, "").slice(0, 80) || "index";
  function postCode() {
    try { var v = JSON.parse(localStorage.getItem("ramani_src") || "null"), c = v && Date.now() - v.at < 30 * 864e5 ? String(v.campaign || "") : ""; return /^C\d{3,}$/i.test(c) ? c.toUpperCase() : ""; }
    catch (e) { return ""; }
  }
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!a) return;
    var m = (a.getAttribute("href") || "").match(/^(https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/[^?#]*)(\?[^#]*)?/i);
    if (!m) return;
    try {
      var q = new URLSearchParams((m[2] || "").slice(1)), t = q.get("text") || "";
      if (/\(page:/i.test(t) || /\bref\W{0,3}PT\d+/i.test(t) || /\bR-[A-Z0-9]{4,}\b/.test(t) || /partner with Ramani/i.test(t)) return;
      var c = /\bcode\W{0,3}C\d{3,}\b/i.test(t) ? "" : postCode();
      q.set("text", (t || "Hi Ramani") + "\n\n(page: " + page + (c ? ", code " + c : "") + ")");
      a.setAttribute("href", m[1] + "?" + q.toString().replace(/\+/g, "%20"));
    } catch (x) {}
  }, true);
})();

// Google Analytics (GA4, the same property as www.ramani.io). It follows the cookie banner: until a visitor taps
// Accept, Google only gets cookieless pings (Consent Mode). Two events for reports and for Google Ads to learn from:
// generate_lead (sign_up for the newsletter) when a form reaches /api/lead, and whatsapp_click when someone taps a
// WhatsApp link, with the campaign code if the link has one. Names, numbers and messages are never sent.
// Admin pages and the internal sales desk are left out.
(function () {
  var ID = "G-NSDYTDPTFS", w = window;
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) || /^\/(admin(\/|$)|sales-desk)/.test(location.pathname)) return;
  function consented() { try { return localStorage.getItem("ramani_cookie") === "yes"; } catch (e) { return false; } }
  w.dataLayer = w.dataLayer || [];
  function gtag() { w.dataLayer.push(arguments); }
  w.gtag = w.gtag || gtag;
  gtag("consent", "default", { analytics_storage: consented() ? "granted" : "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  gtag("js", new Date());
  gtag("config", ID);
  var sc = document.createElement("script"); sc.async = true; sc.src = "https://www.googletagmanager.com/gtag/js?id=" + ID;
  (document.head || document.documentElement).appendChild(sc);
  var page = (location.pathname.split("/").pop() || "index").replace(/\.html$/, "").slice(0, 80) || "index";
  document.addEventListener("click", function (e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    if (t.closest("#ck-y")) { gtag("consent", "update", { analytics_storage: "granted" }); return; }
    var a = t.closest("a[href]");
    if (!a) return;
    var h = a.getAttribute("href") || "";
    if (!/^(https?:)?\/\/(wa\.me|api\.whatsapp\.com)\/|^whatsapp:/i.test(h)) return;
    var c = ""; try { c = (decodeURIComponent(h).match(/\bcode\W{0,3}(C\d{3,})\b/i) || [])[1] || ""; } catch (x) {}
    gtag("event", "whatsapp_click", { page_name: page, campaign_code: c.toUpperCase(), transport_type: "beacon" });
  }, true);
  if (!w.fetch) return;
  var inner = w.fetch;
  w.fetch = function (u, o) {
    var p = inner.apply(w, arguments);
    try {
      var url = typeof u === "string" ? u : (u && u.url) || "";
      var path = url.indexOf(location.origin) === 0 ? url.slice(location.origin.length) : url;
      if (w.RAMANI && path === w.RAMANI.endpoint && o && String(o.method || "").toUpperCase() === "POST" && typeof o.body === "string") {
        var type = ""; try { type = String(JSON.parse(o.body).type || ""); } catch (x) {}
        if (!/^(semacall_|call_logged|profile_answer)/.test(type)) {
          var ev = /^newsletter/.test(type) ? "sign_up" : "generate_lead";
          p.then(function (r) { if (r && r.ok) gtag("event", ev, { form_type: type.slice(0, 40), page_name: page }); }, function () {});
        }
      }
    } catch (x) {}
    return p;
  };
})();
