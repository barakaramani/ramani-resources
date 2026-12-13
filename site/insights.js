/* One tap profile question. Loaded on every page by config.js.
   For a visitor who already left their phone or email on a Ramani form, it shows ONE short question per visit
   (what they import, where from, how often ...), answered with a single tap. Never a long form, never twice in a day,
   and "Not now" is always there. Each answer goes to /api/lead as "profile_answer" and fills the BDM's view of the importer. */
(function () {
  if (window.__rgInsights) return; window.__rgInsights = 1;
  var R = window.RAMANI || {}, KEY = "ramani_profile";
  function get() { try { return JSON.parse(localStorage.getItem(KEY) || "null") || { done: {}, last: 0 }; } catch (e) { return { done: {}, last: 0 }; } }
  function put(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} }
  function sw() { try { return localStorage.getItem("rg_lang") === "sw"; } catch (e) { return false; } }

  // [field, English question, Kiswahili question, [[value, English, Kiswahili], ...]]
  var Q = [
    ["goods", "What do you import most?", "Unaagiza bidhaa gani zaidi?", [["cosm", "Cosmetics", "Vipodozi"], ["parts", "Spare parts and tyres", "Vipuri na matairi"], ["textile", "Clothes and shoes", "Nguo na viatu"], ["elec", "Electronics", "Vifaa vya umeme"], ["build", "Building materials", "Vifaa vya ujenzi"], ["food", "Food and drinks", "Vyakula na vinywaji"], ["household", "Household goods", "Bidhaa za nyumbani"], ["other", "Something else", "Nyingine"]]],
    ["origin", "Where do you buy from most?", "Unanunua kutoka nchi gani zaidi?", [["China", "China", "China"], ["India", "India", "India"], ["UAE", "Dubai", "Dubai"], ["Turkey", "Turkey", "Uturuki"], ["Kenya", "Kenya", "Kenya"], ["Other", "Somewhere else", "Kwingineko"]]],
    ["frequency", "How often do you import?", "Unaagiza mara ngapi?", [["monthly", "Every month", "Kila mwezi"], ["quarterly", "Every 2 to 3 months", "Kila miezi 2 hadi 3"], ["twice_a_year", "2 or 3 times a year", "Mara 2 au 3 kwa mwaka"], ["yearly", "Once a year or less", "Mara moja kwa mwaka au chini"], ["first_order", "Planning my first order", "Napanga oda ya kwanza"]]],
    ["order_value_usd", "How big is a typical order?", "Oda yako ya kawaida ni kiasi gani?", [["2500", "Under TZS 10M", "Chini ya TZS milioni 10"], ["11000", "TZS 10M to 50M", "TZS milioni 10 hadi 50"], ["47000", "TZS 50M to 200M", "TZS milioni 50 hadi 200"], ["100000", "Over TZS 200M", "Zaidi ya TZS milioni 200"]]],
    ["next_order", "When is your next order?", "Oda yako ijayo ni lini?", [["this_month", "This month", "Mwezi huu"], ["1_3_months", "In 1 to 3 months", "Ndani ya miezi 1 hadi 3"], ["later", "Later than that", "Baada ya hapo"], ["not_sure", "Not sure yet", "Sina uhakika"]]],
    ["city", "Where is your business?", "Biashara yako iko wapi?", [["Dar es Salaam", "Dar es Salaam", "Dar es Salaam"], ["Arusha", "Arusha", "Arusha"], ["Mwanza", "Mwanza", "Mwanza"], ["Dodoma", "Dodoma", "Dodoma"], ["Mbeya", "Mbeya", "Mbeya"], ["Zanzibar", "Zanzibar", "Zanzibar"], ["Other", "Another town", "Mji mwingine"]]],
    ["pay_method", "How do you usually pay suppliers?", "Unawalipaje wasambazaji kwa kawaida?", [["bank", "Bank transfer", "Uhamisho wa benki"], ["agent", "Payment agent", "Wakala wa malipo"], ["mobile", "Mobile money or apps", "Pesa za simu au programu"], ["platform", "Alibaba or similar", "Alibaba au jukwaa jingine"], ["cash", "Cash on a trip", "Taslimu kwenye safari"]]],
    ["pain", "What is hardest about importing for you?", "Nini kigumu zaidi kwako kwenye uagizaji?", [["cash", "Cash to order enough stock", "Pesa za kuagiza stoku"], ["payment", "Paying suppliers safely", "Kumlipa msambazaji kwa usalama"], ["suppliers", "Finding suppliers I trust", "Kupata msambazaji wa kuaminika"], ["shipping", "Shipping cost", "Gharama ya usafirishaji"], ["clearing", "Clearing at the port", "Kutoa mzigo bandarini"], ["permits", "Permits and standards", "Vibali na viwango"]]],
    ["years_trading", "How long have you been trading?", "Biashara yako ina muda gani?", [["under_1", "Under a year", "Chini ya mwaka 1"], ["1_3", "1 to 3 years", "Mwaka 1 hadi 3"], ["3_plus", "More than 3 years", "Zaidi ya miaka 3"]]],
  ];

  function me() { try { return R.people && R.people.me && R.people.me(); } catch (e) { return null; } }
  function next(st) { for (var i = 0; i < Q.length; i++) if (!st.done[Q[i][0]]) return Q[i]; return null; }
  var shown = false;
  function maybeShow() {
    if (shown) return; var m = me(); if (!m || !(m.phone || m.email)) return;
    var st = get(); if (Date.now() - (st.last || 0) < 20 * 3600e3) return;
    try { if (sessionStorage.getItem("ramani_profile_seen")) return; } catch (e) {}
    var q = next(st); if (!q) return;
    shown = true; try { sessionStorage.setItem("ramani_profile_seen", "1"); } catch (e) {}
    st.last = Date.now(); put(st); render(q, m);
  }

  function render(q, m) {
    var S = sw(), box = document.createElement("section");
    box.id = "rg-q"; box.setAttribute("aria-label", S ? "Swali moja fupi" : "One quick question"); box.setAttribute("data-noi18n", "");
    box.style.cssText = "position:fixed;left:max(16px,env(safe-area-inset-left,0px));bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:57;width:min(360px,calc(100vw - 32px));background:#fff;color:#1F2937;border:1px solid #D9DDE7;border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.18);padding:14px 16px;font:400 14px/1.45 Inter,system-ui,sans-serif";
    var h = document.createElement("p"); h.style.cssText = "margin:0 0 2px;font-weight:700;font-size:15px"; h.textContent = S ? q[2] : q[1];
    var why = document.createElement("p"); why.style.cssText = "margin:0 0 10px;color:#4B5563;font-size:13px";
    why.textContent = S ? "Bonyeza mara moja. Inatusaidia kukutumia bei na taarifa zinazohusu bidhaa zako." : "One tap. It helps us send you prices and alerts for your own goods.";
    var wrap = document.createElement("div"); wrap.style.cssText = "display:flex;flex-wrap:wrap;gap:6px";
    q[3].forEach(function (o) {
      var b = document.createElement("button"); b.type = "button"; b.textContent = S ? o[2] : o[1];
      b.style.cssText = "border:1px solid #C9D2E3;background:#F7F9FF;color:#1E222E;border-radius:999px;padding:7px 12px;font:600 13px Inter,system-ui,sans-serif;cursor:pointer";
      b.addEventListener("click", function () { answer(q[0], o[0], m, box); });
      wrap.appendChild(b);
    });
    var later = document.createElement("button"); later.type = "button"; later.textContent = S ? "Sio sasa" : "Not now";
    later.style.cssText = "margin-top:10px;border:0;background:none;color:#4B5563;font:600 13px Inter,system-ui,sans-serif;cursor:pointer;padding:4px 0;text-decoration:underline";
    later.addEventListener("click", function () { box.remove(); if (window.rtrack) window.rtrack("profile_q_skipped", { field: q[0] }); });
    // "Not you?": on a shared computer this question may be for the last visitor. Clears what this browser remembers.
    var notme = document.createElement("button"); notme.type = "button"; notme.textContent = S ? "Si wewe?" : "Not you?";
    notme.style.cssText = later.style.cssText + ";margin-left:14px";
    notme.addEventListener("click", function () { box.remove(); if (R.forgetMe) R.forgetMe(); if (window.rtrack) window.rtrack("visitor_forgot", { from: "profile_q" }); });
    var foot = document.createElement("div"); foot.appendChild(later); foot.appendChild(notme);
    box.appendChild(h); box.appendChild(why); box.appendChild(wrap); box.appendChild(foot);
    document.body.appendChild(box);
    if (window.rtrack) window.rtrack("profile_q_shown", { field: q[0] });
  }

  function answer(field, value, m, box) {
    var st = get(); st.done[field] = 1; put(st);
    if (R.send) R.send("profile_answer", { field: field, value: value, name: m.name || "", phone: m.phone || "", email: m.email || "" }, { quiet: true });
    if (window.rtrack) window.rtrack("profile_q_answered", { field: field });
    box.replaceChildren(); var t = document.createElement("p"); t.style.cssText = "margin:0;font-weight:700";
    t.textContent = sw() ? "Asante! Tutatumia hili kukutumia taarifa zinazokufaa." : "Thanks! We will use this to send you things that fit your business.";
    box.appendChild(t); setTimeout(function () { box.remove(); }, 2500);
  }

  // Ask only after the visitor has used the page a little: they changed a tool input, or just left their details.
  var timer = null;
  function soon(ms) { if (shown) return; clearTimeout(timer); timer = setTimeout(maybeShow, ms); }
  document.addEventListener("change", function (e) { var t = e.target; if (t && t.closest && t.closest("#rg-q,.lg-back,[role=dialog]")) return; soon(8000); }, true);
  window.addEventListener("ramani-lead", function () { soon(4000); });
})();
