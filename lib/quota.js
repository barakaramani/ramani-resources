// Counters for limits that are not per request: SMS per phone number per day, SMS codes per number, and the site's
// daily SMS budget. Counted in the rate_limits table (db/schema_v8.sql) under their own keys; phone numbers are stored
// only as a short salted hash. If the table or D1 has a problem the counter allows the send (fail open), like lib/ratelimit.js.
// Settings: SMS_PER_NUMBER_DAY (default 3), SMS_DAILY_MAX (default 300), ALERT_EMAIL (who hears when the budget is hit).

const DAY = 864e5, HOUR = 36e5;

export async function hashKey(env, s) {
  const salt = env.RATE_SALT || env.EMAIL_SECRET || "ramani";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + "|q|" + s));
  return [...new Uint8Array(d)].slice(0, 10).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Counts one use of `key` in the current window and says whether it is still within `limit`.
export async function take(env, key, limit, windowMs) {
  if (!env.DB) return { ok: true, n: 0 };
  const now = Date.now(), win = Math.floor(now / windowMs), k = "q:" + key + ":" + win;
  try {
    const r = await env.DB.prepare("INSERT INTO rate_limits (k, n, reset_at) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n").bind(k, (win + 1) * windowMs).first();
    const n = (r && r.n) || 0;
    return { ok: n <= limit, n };
  } catch { return { ok: true, n: 0 }; }
}

// May we send an automatic SMS (kind "auto") or an SMS code (kind "otp") to this number now?
// Messages a BDM approved, and internal SMS to BDMs, do not go through here.
export async function smsAllowed(env, phone, kind = "auto") {
  const h = await hashKey(env, String(phone || ""));
  if (kind === "otp") {
    const hour = await take(env, "otp_h:" + h, 3, HOUR); if (!hour.ok) return { ok: false, reason: "too_many_codes" };
    const day = await take(env, "otp_d:" + h, 5, DAY); if (!day.ok) return { ok: false, reason: "too_many_codes" };
  } else {
    const per = Math.max(1, Number(env.SMS_PER_NUMBER_DAY) || 3);
    const one = await take(env, "sms_n:" + h, per, DAY); if (!one.ok) return { ok: false, reason: "number_daily_limit" };
  }
  const max = Math.max(1, Number(env.SMS_DAILY_MAX) || 300);
  const all = await take(env, "sms_all", max, DAY);
  if (!all.ok) {
    if (all.n === max + 1) { // the first message over the budget today: tell the team once
      await alertTeam(env, "Ramani SMS budget reached for today", `The site reached its daily limit of ${max} automatic SMS (SMS_DAILY_MAX). ` +
        "Automatic SMS and SMS codes are paused until midnight UTC. If this is unexpected, check the leads list for a burst of sign ups with unfamiliar numbers.").catch(() => {});
    }
    return { ok: false, reason: "daily_budget" };
  }
  return { ok: true };
}

// A plain email to the team (ALERT_EMAIL, comma separated). Does nothing when no email provider or address is set.
export async function alertTeam(env, subject, text) {
  const to = String(env.ALERT_EMAIL || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!to.length) return { skipped: "no_alert_email" };
  const { emailProvider } = await import("./email.js"); const provider = emailProvider(env);
  if (!provider) return { skipped: "no_provider" };
  const html = "<p>" + String(text).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])) + "</p>";
  const send = provider === "resend" ? (await import("./resend.js")).resendSend : (await import("./ses.js")).sesSend;
  for (const addr of to.slice(0, 5)) await send(env, { to: addr, subject, text, html, tags: [["kind", "alert"]] });
  return { sent: true };
}
