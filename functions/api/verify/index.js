// GET /api/verify  ·  Public. Tells the site whether phone codes are switched on, so pages only ask for a code when they can send one.
import { json } from "../../../lib/contact.js";
import { otpOn } from "../../../lib/verify.js";

export async function onRequestGet({ env }) {
  return new Response(JSON.stringify({ on: otpOn(env) }), { headers: { "content-type": "application/json", "cache-control": "public, max-age=300" } });
}
export const onRequestPost = () => json({ error: "use /api/verify/start or /api/verify/check" }, 405);
