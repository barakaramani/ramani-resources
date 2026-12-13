// Runs in front of every page and API request.
// 1. Rate limiting for the API (lib/ratelimit.js): too many requests from one IP get 429 with Retry-After.
// 2. Learn images uploaded in the staff editor live in R2 (binding LEARN_IMAGES) and are served at /_blob/<id>.
// 3. data/live.js gets today's exchange rates (lib/fx.js) and a note that rates may vary.
//    If the rate source is down, the saved rates in the file are used and the note still shows.
// 4. Security headers on every response (see docs/SECURITY.md).
// 5. Keep test copies out of Google: anything served on a pages.dev address is marked noindex.
//    Once ramani.io is connected, the live pages are indexed as normal.
import { liveRates, liveScript } from "../lib/fx.js";
import { ruleFor, overLimit } from "../lib/ratelimit.js";

// Pages taken off the site, and duplicate pages merged into one: old links keep working and send people (and search engines) on.
// Weak fits for Ramani's customers: four wholesaler admin tools and business trips to countries our importers rarely buy from.
const MOVED = {
  "/wholesale-price-list": "/wholesalers",
  "/shop-order-link": "/wholesalers",
  "/upcountry-delivery-cost": "/wholesalers",
  "/fast-slow-moving-stock": "/wholesalers",
  "/business-trip-to-belgium": "/trip-planner",
  "/business-trip-to-brazil": "/trip-planner",
  "/business-trip-to-france": "/trip-planner",
  "/business-trip-to-germany": "/trip-planner",
  "/business-trip-to-italy": "/trip-planner",
  "/business-trip-to-netherlands": "/trip-planner",
  "/business-trip-to-spain": "/trip-planner",
  "/business-trip-to-uk": "/trip-planner",
  "/business-trip-to-usa": "/trip-planner",
  "/business-trip-to-burundi": "/trip-planner",
  "/business-trip-to-dr-congo": "/trip-planner",
  "/business-trip-to-malawi": "/trip-planner",
  "/business-trip-to-mozambique": "/trip-planner",
  "/business-trip-to-rwanda": "/trip-planner",
  "/business-trip-to-uganda": "/trip-planner",
  "/business-trip-to-zambia": "/trip-planner",
  "/business-trip-planner": "/trip-planner",
  "/payment-calculator": "/usd-payment-calculator",
  "/biashara": "/community",
};

// Content Security Policy. Inline scripts and styles are allowed because the pages are built with them;
// everything else is limited to this site plus the few services the pages really use:
// Google Fonts, Cloudflare Turnstile, PostHog analytics (only loads after cookie consent), Google Analytics
// (cookieless until cookie consent, see site/config.js) and YouTube embeds.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://eu-assets.i.posthog.com https://us-assets.i.posthog.com https://www.googletagmanager.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://challenges.cloudflare.com https://*.posthog.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com",
  "frame-src https://challenges.cloudflare.com https://www.youtube-nocookie.com https://www.youtube.com",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "upgrade-insecure-requests",
].join("; ");

const SECURITY_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
};

function secure(res, url) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) r.headers.set(k, v);
  const type = r.headers.get("content-type") || "";
  if (type.includes("text/html")) r.headers.set("Content-Security-Policy", CSP);
  if (url.pathname.startsWith("/api/") && !r.headers.has("cache-control")) r.headers.set("Cache-Control", "no-store");
  if (url.hostname.endsWith(".pages.dev")) r.headers.set("X-Robots-Tag", "noindex, nofollow");
  return r;
}

export async function onRequest({ request, next, env }) {
  const url = new URL(request.url);
  const moved = (request.method === "GET" || request.method === "HEAD") && MOVED[url.pathname.replace(/\.html$/, "").replace(/\/+$/, "")];
  if (moved) return secure(new Response(null, { status: 301, headers: { location: moved + url.search + url.hash } }), url);

  const rule = ruleFor(request.method, url.pathname);
  if (rule) {
    const over = await overLimit(env, request, rule);
    if (over) {
      return secure(new Response(JSON.stringify({ ok: false, error: "too_many_requests", retry_after: over.retryAfter }), {
        status: 429, headers: { "content-type": "application/json", "retry-after": String(over.retryAfter) },
      }), url);
    }
  }

  if (url.pathname.startsWith("/_blob/")) {
    const key = url.pathname.slice(7);
    const obj = env.LEARN_IMAGES && /^[a-f0-9]{32}\.(png|jpg|webp|gif)$/.test(key) ? await env.LEARN_IMAGES.get("learn/" + key) : null;
    if (!obj) return secure(new Response("Not found", { status: 404 }), url);
    return secure(new Response(obj.body, { headers: { "content-type": (obj.httpMetadata && obj.httpMetadata.contentType) || "application/octet-stream", "cache-control": "public, max-age=31536000, immutable" } }), url);
  }

  let res = await next();
  if (url.pathname === "/data/live.js" && res.ok) {
    let fx = null;
    try { fx = await liveRates(); } catch {}
    const body = (await res.text()) + liveScript(fx);
    res = new Response(body, { status: 200, headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=1800" } });
  }
  return secure(res, url);
}
