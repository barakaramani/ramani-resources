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
          (path === RAMANI.endpoint || path === RAMANI.brainEndpoint || path === "/api/c/auth/start")) {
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
