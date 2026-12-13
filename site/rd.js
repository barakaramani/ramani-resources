/* Ramani Resources, simple layout helpers: language, header, phone bottom bar, contact sheet, leads, WhatsApp confirmations. */
(function () {
  var RD = window.RD = {};
  var WA = "255747133386";
  var KEY = "rg_lang"; // shared with i18n/engine.js, so the choice follows people across the site
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  RD.lang = function () { return get(KEY) === "sw" ? "sw" : "en"; };
  RD.sw = function () { return RD.lang() === "sw"; };
  RD.t = function (en, sw) { return RD.sw() ? sw : en; };

  // Every element with data-sw has its Kiswahili text there; the English stays in the markup.
  RD.apply = function () {
    var sw = RD.sw();
    document.documentElement.lang = sw ? "sw" : "en";
    document.querySelectorAll("[data-sw]").forEach(function (el) {
      if (el.dataset.en == null) el.dataset.en = el.textContent;
      el.textContent = sw ? el.dataset.sw : el.dataset.en;
    });
    document.querySelectorAll("[data-sw-ph]").forEach(function (el) {
      if (el.dataset.enPh == null) el.dataset.enPh = el.getAttribute("placeholder") || "";
      el.setAttribute("placeholder", sw ? el.dataset.swPh : el.dataset.enPh);
    });
    document.querySelectorAll(".rd-lang button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.lang === RD.lang())); });
    document.dispatchEvent(new CustomEvent("rd-lang"));
  };
  RD.setLang = function (l) { put(KEY, l === "sw" ? "sw" : "en"); RD.apply(); };

  var page = (location.pathname.split("/").pop() || "index.html").replace(/\.html$/, "") || "index";
  var ICON = {
    home: '<path d="M3 11l9-7 9 7v9H3z"/>',
    tools: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    learn: '<path d="M4 5h7a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-5a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h5z"/>',
    ask: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/>',
    wa: '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/>'
  };
  RD.icon = function (n) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[n] + "</svg>"; };
  RD.waLink = function (text) { return "https://wa.me/" + WA + (text ? "?text=" + encodeURIComponent(text) : ""); };

  function header() {
    var h = document.querySelector("[data-rd-header]");
    if (!h) return;
    var cur = function (p) { return page === p ? ' aria-current="page"' : ""; };
    h.className = "rd-hd";
    h.innerHTML = '<div class="rd-wrap"><a class="rd-logo" href="index.html" aria-label="Ramani home"><img src="brand/ramani-wordmark.png" alt="Ramani" width="90" height="26"></a>' +
      '<nav class="rd-nav" aria-label="Main"><a href="tools.html"' + cur("tools") + ' data-sw="Zana">Tools</a><a href="learn.html"' + cur("learn") + ' data-sw="Jifunze">Learn</a>' +
      '<a href="community.html"' + cur("community") + ' data-sw="Jumuiya">Community</a><a href="events.html"' + cur("events") + ' data-sw="Matukio">Events</a>' +
      '<a href="https://ramani.io" data-sw="Mtaji wa uagizaji">Import finance</a></nav><span class="rd-sp"></span>' +
      '<div class="rd-lang" role="group" aria-label="Language"><button type="button" data-lang="sw">SW</button><button type="button" data-lang="en">EN</button></div>' +
      '<a class="rd-wa" href="' + RD.waLink() + '">' + RD.icon("wa") + '<span data-sw="Tuandikie WhatsApp">WhatsApp us</span></a></div>';
    h.querySelectorAll(".rd-lang button").forEach(function (b) { b.addEventListener("click", function () { RD.setLang(b.dataset.lang); }); });
  }

  function bottom() {
    if (document.querySelector(".rd-bn")) return;
    var n = document.createElement("nav");
    n.className = "rd-bn"; n.setAttribute("aria-label", "Quick links");
    var cur = function (p) { return page === p ? ' aria-current="page"' : ""; };
    n.innerHTML = '<a href="index.html"' + cur("index") + ">" + RD.icon("home") + '<span data-sw="Mwanzo">Home</span></a>' +
      '<a href="tools.html"' + cur("tools") + ">" + RD.icon("tools") + '<span data-sw="Zana">Tools</span></a>' +
      '<a href="learn.html"' + cur("learn") + ">" + RD.icon("learn") + '<span data-sw="Jifunze">Learn</span></a>' +
      '<button type="button" data-uliza>' + RD.icon("ask") + "<span>Uliza</span></button>" +
      '<a href="' + RD.waLink() + '">' + RD.icon("wa") + "<span>WhatsApp</span></a>";
    document.body.appendChild(n);
    n.querySelector("[data-uliza]").addEventListener("click", RD.uliza);
  }
  RD.uliza = function (q) {
    if (window.UlizaRamani) { typeof q === "string" && q ? window.UlizaRamani.ask(q) : window.UlizaRamani.open(); }
    else location.href = RD.waLink(typeof q === "string" ? q : "");
  };

  // ---------- contact: name, company and WhatsApp number, asked once ----------
  RD.phone = function (v) {
    var d = String(v || "").replace(/\D/g, "");
    if (d.indexOf("00") === 0) d = d.slice(2);
    if (d.length === 10 && d[0] === "0") d = "255" + d.slice(1);
    if (d.length === 9 && /^[67]/.test(d)) d = "255" + d;
    return /^255[67]\d{8}$/.test(d) ? d : (/^\d{10,15}$/.test(d) && d.indexOf("255") !== 0 ? d : "");
  };
  RD.me = function () { try { return JSON.parse(get("rd_me") || "null") || null; } catch (e) { return null; } };
  RD.saveMe = function (m) { put("rd_me", JSON.stringify({ name: m.name, business: m.business, phone: m.phone })); };
  // Reads name, company and phone inputs inside a form (data-k="name|business|phone"); shows a message when one is missing.
  RD.readContact = function (form) {
    var v = function (k) { var el = form.querySelector('[data-k="' + k + '"]'); return el ? String(el.value || "").trim() : ""; };
    var out = { name: v("name"), business: v("business"), phone: RD.phone(v("phone")) };
    var err = form.querySelector(".rd-err");
    var msg = !out.name ? RD.t("Please add your name.", "Tafadhali andika jina lako.")
      : !out.business ? RD.t("Please add your company name.", "Tafadhali andika jina la kampuni yako.")
      : !out.phone ? RD.t("Please add a WhatsApp number, for example 0712 345 678.", "Tafadhali andika namba ya WhatsApp, mfano 0712 345 678.") : "";
    if (err) err.textContent = msg;
    if (msg) return null;
    RD.saveMe(out);
    return out;
  };
  RD.fill = function (form) {
    var me = RD.me(); if (!me) return;
    ["name", "business", "phone"].forEach(function (k) { var el = form.querySelector('[data-k="' + k + '"]'); if (el && !el.value && me[k]) el.value = k === "phone" ? "+" + me[k] : me[k]; });
  };
  var sheet, sheetDone;
  // Asks for the contact once, in a sheet, then runs fn(contact). Later calls use the saved contact.
  RD.need = function (title, fn) {
    var me = RD.me();
    if (me && me.name && me.business && me.phone) return fn(me);
    if (!sheet) {
      sheet = document.createElement("div"); sheet.className = "rd-sheet"; sheet.hidden = true;
      sheet.innerHTML = '<div role="dialog" aria-modal="true" aria-labelledby="rd-sh-t"><form class="rd-form" novalidate>' +
        '<strong id="rd-sh-t" style="font-size:18px"></strong><span class="rd-sm rd-mu" data-sw="Tunauliza mara moja tu. Kila kitu kinakuja WhatsApp.">We ask once. Everything comes to your WhatsApp.</span>' +
        fields("sh") + '<p class="rd-err" role="alert"></p><button class="rd-btn" type="submit" data-sw="Endelea">Continue</button>' +
        '<button class="rd-btn rd-out" type="button" data-close data-sw="Funga">Close</button></form></div>';
      document.body.appendChild(sheet);
      sheet.addEventListener("click", function (e) { if (e.target === sheet || e.target.hasAttribute("data-close")) sheet.hidden = true; });
      sheet.querySelector("form").addEventListener("submit", function (e) {
        e.preventDefault(); var c = RD.readContact(this); if (!c) return; sheet.hidden = true; if (sheetDone) sheetDone(c);
      });
      RD.apply();
    }
    sheet.querySelector("#rd-sh-t").textContent = title;
    sheetDone = fn; RD.fill(sheet.querySelector("form")); sheet.hidden = false;
    var first = sheet.querySelector("input"); if (first) first.focus();
  };
  function fields(p) {
    return '<div class="rd-f"><label for="' + p + '-n" data-sw="Jina lako">Your name</label><input id="' + p + '-n" data-k="name" autocomplete="name" required></div>' +
      '<div class="rd-f"><label for="' + p + '-b" data-sw="Jina la kampuni">Company name</label><input id="' + p + '-b" data-k="business" autocomplete="organization" required></div>' +
      '<div class="rd-f"><label for="' + p + '-p" data-sw="Namba ya WhatsApp">WhatsApp number</label><input id="' + p + '-p" data-k="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+255" required></div>';
  }
  RD.fields = fields;

  // ---------- leads ----------
  RD.lead = function (type, data) {
    var body = { id: "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), type: type, page: page + ".html", at: new Date().toISOString(),
      lang: RD.lang(), data: Object.assign({ marketing_consent: true, language: RD.lang() }, data || {}) };
    return fetch("/api/lead", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return { ok: r.ok }; }); }, function () { return { ok: false }; });
  };
  var AB = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  RD.code = function () { var s = "R-"; for (var i = 0; i < 5; i++) s += AB[Math.floor(Math.random() * AB.length)]; return s; };
  // Saves a confirmation under a code and opens WhatsApp with the code typed in; the Ramani number answers with the summary.
  RD.confirm = function (o) {
    var code = RD.code();
    var text = RD.t("Hi Ramani, please confirm my " + o.what + ". Code: " + code, "Habari Ramani, naomba uthibitisho wa " + o.whatSw + ". Namba: " + code);
    var p = RD.lead("result_export", { channel: "whatsapp", code: code, kind: "confirm", tool: o.title, title: o.title, summary: o.summary, item: o.item || "",
      url: location.href.split("#")[0], name: o.contact.name, business: o.contact.business, phone: o.contact.phone });
    var go = function () { location.href = RD.waLink(text); };
    p.then(go, go);
    setTimeout(go, 2500);
    return code;
  };

  // The old Learn links (index.html#learn, #p-...) now live on learn.html
  RD.blogHash = function () {
    var h = location.hash || "";
    if (page === "index" && /^#(learn|p-|t-|a-|d-|edit-|write|search)/.test(h)) { location.replace("learn.html" + h); return true; }
    return false;
  };

  function init() { header(); bottom(); RD.apply(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
