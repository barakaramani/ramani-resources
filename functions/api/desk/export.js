// GET /api/desk/export?format=semacall|full&owner=me|all|<email>&new=1&mark=1  ·  Staff only (Cloudflare Access).
// A CSV file that opens in Excel and Google Sheets.
//   format=semacall  the columns SemaCall's Import contacts reads (Customers > Import contacts): phone, name, email, notes;
//                    the other columns (owner, owner_email, company, city, tags, ramani_id) become SemaCall custom fields.
//                    SemaCall adds or updates by phone, so importing the same person twice does not make a duplicate.
//                    new=1 gives only leads not yet in SemaCall; mark=1 records them as exported, so tomorrow's file has only new ones.
//   format=full      everything we know: profile, scores, stage, owner and the last call. For reports and for managers.
// The daily routine until SemaCall has a contacts API: each BDM (or the manager with owner=all) downloads the SemaCall file
// with new=1 and mark=1 and imports it into their SemaCall campaign.
import { staff } from "../../../lib/contact.js";
import { describe, GOODS } from "../../../lib/profile.js";
import { bdms } from "../../../lib/assign.js";
import { contactNote, contactTags } from "../../../lib/semacall.js";

// Excel runs a cell that starts with = + - @ as a formula; a leading ' keeps it as text.
export function cell(v) {
  let s = v == null ? "" : String(v).replace(/\r?\n/g, " ");
  if (/^[=+\-@\t]/.test(s) && !/^\+\d{6,15}$/.test(s)) s = "'" + s; // phone numbers like +255712345678 stay as they are
  return /[",;]/.test(s) || s !== s.trim() ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export const csv = (rows) => "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export async function onRequestGet({ request, env }) {
  const who = await staff(request, env); if (!who) return new Response(JSON.stringify({ error: "staff_only" }), { status: 401, headers: { "content-type": "application/json" } });
  const u = new URL(request.url), format = u.searchParams.get("format") === "full" ? "full" : "semacall";
  let owner = (u.searchParams.get("owner") || "me").toLowerCase(); if (owner === "me") owner = String(who).toLowerCase();
  const onlyNew = u.searchParams.get("new") === "1", mark = u.searchParams.get("mark") === "1" && format === "semacall";
  const where = ["phone IS NOT NULL"], args = [];
  if (owner !== "all") { args.push(owner); where.push("LOWER(owner_bdm) = ?" + args.length); } else where.push("owner_bdm IS NOT NULL");
  if (format === "semacall") where.push("opt_out = 0 AND stage IN ('MQL','SQL','application')");
  if (onlyNew) where.push("(semacall_status IS NULL OR semacall_status = 'failed')");
  const r = await env.DB.prepare("SELECT * FROM people WHERE " + where.join(" AND ") + " ORDER BY owner_bdm, mql_score DESC LIMIT 2000").bind(...args).all();
  const list = r.results || [], names = {}; for (const b of bdms(env)) names[b.email] = b.name;
  const day = new Date().toISOString().slice(0, 10);
  let rows;
  if (format === "semacall") {
    rows = [["phone", "name", "email", "notes", "owner", "owner_email", "company", "city", "tags", "ramani_id"]];
    for (const p of list) { const o = names[String(p.owner_bdm).toLowerCase()] || "";
      rows.push([p.phone, p.name || "", p.email || "", (o ? "BDM: " + o + ". " : "") + contactNote(p, describe(p)), o, p.owner_bdm || "", p.business || "", p.city || "", contactTags(p).join(" "), p.id]); }
  } else {
    const last = {};
    if (list.length) {
      const c = await env.DB.prepare("SELECT person_id, at, summary, next_step, next_date FROM calls WHERE channel = 'call' ORDER BY at DESC LIMIT 5000").all();
      for (const x of c.results || []) if (!last[x.person_id]) last[x.person_id] = x;
    }
    rows = [["Name", "Phone", "Email", "Business", "Stage", "MQL score", "Profile known (of 10)", "Owner", "Product", "Buys from", "Typical order (USD)", "How often", "Next order", "City", "Years trading", "Pays suppliers by", "Clearing agent", "Hardest part", "In SemaCall", "First seen", "Last seen", "Last call", "Last call summary", "Next step", "Next step date"]];
    for (const p of list) { const l = last[p.id] || {};
      rows.push([p.name || "", p.phone, p.email || "", p.business || "", p.stage, p.mql_score || 0, p.profile_score || 0, names[String(p.owner_bdm || "").toLowerCase()] || p.owner_bdm || "",
        GOODS[p.goods] || p.goods || "", p.origin || "", p.order_value_usd || "", p.frequency || "", p.next_order || "", p.city || "", p.years_trading || "", p.pay_method || "", p.clearing_agent || "", p.pain || "",
        p.semacall_status || "", String(p.first_seen || "").slice(0, 10), String(p.last_seen || "").slice(0, 10), String(l.at || "").slice(0, 10), l.summary || "", l.next_step || "", l.next_date || ""]); }
  }
  if (mark && list.length) {
    const now = new Date().toISOString();
    await env.DB.batch(list.map((p) => env.DB.prepare("UPDATE people SET semacall_status = 'exported', semacall_at = ?2 WHERE id = ?1").bind(p.id, now)));
  }
  const tag = owner === "all" ? "all" : (names[owner] || owner.split("@")[0]).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return new Response(csv(rows), { headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "no-store",
    "content-disposition": `attachment; filename="ramani-${format === "full" ? "leads" : "semacall"}-${tag}-${day}.csv"` } });
}
