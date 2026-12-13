# Ramani Resources

The Ramani resource site for Tanzanian importers, plus the backend that runs on Cloudflare.

**What is in it**
- Free tools: landed cost, permits, order timeline, container load, clearing cost, demurrage, invoices and more.
- The resource library, the Academy, the glossary, downloads and the importer report.
- The Biashara Tanzania community page.
- Uliza Ramani, the AI assistant.
- The staff sales desk and the newsletter page.

**Built by:** Baraka Mafole (Growth and Community).
**Reviewed and deployed by:** Calvin Usiri (CTO).

## How the repo is laid out

| Folder | What it is |
|---|---|
| `site/` | The website: static HTML, CSS and JS, in English with a Kiswahili switch. This is the Cloudflare Pages output folder. |
| `site/config.js` | Site settings: where forms post and where Uliza Ramani asks. |
| `site/admin/` | Staff pages. Protect them with Cloudflare Access. |
| `functions/` | Cloudflare Pages Functions, the backend: `/api/lead`, `/api/uliza`, `/api/brief`, `/api/semacall/*`, `/api/sms/*` (Ghala) and `/api/email/*`. |
| `lib/` | Shared backend code: the Claude API, Resend email (Amazon SES as a fallback), Ghala SMS, SemaCall adapter, MQL scoring, calculators and knowledge base. |
| `db/` | Database tables for Cloudflare D1. Run them in order: `schema.sql`, `schema_v2.sql`, `schema_v3.sql`, `schema_v4.sql`. |
| `docs/BACKEND.md` | Full backend notes: every endpoint, all the secrets, the SemaCall and Ghala questions, and the Resend and Ghala setup. |

## Cloudflare Pages settings

- **Framework preset:** None
- **Build command:** leave empty
- **Build output directory:** `site`
- **Root directory:** `/` (the repo root, so that `functions/` is picked up)
- **D1 binding:** variable name `DB`. Use one database for previews and a separate one for production.
- **Secrets:** see `docs/BACKEND.md`. The site works without them: forms save leads, and Uliza Ramani answers from the tools until the Claude key is added.

Every pull request gets its own preview link. Pages on `*.pages.dev` are marked noindex (in `functions/_middleware.js`), so they never compete with ramani.io in Google.

## Leads and "Get it on WhatsApp"

- **The lead form** on every tool asks for three things, all required: full name, company or business name, and WhatsApp number. Email is no longer asked, except on the partner bank pages (work email). It is asked once per browser.
- **Every signup goes to the MQL Tracker sheet** (Prospects tab, source Ramani Tools) with the company name, through `lib/tracker.js` and the ramani-leads Worker.
- **Results and downloads go to WhatsApp, not email.** "Get it on WhatsApp" saves the result with a short code (for example R-K7Q2M) and opens WhatsApp with a message to Ramani (+255 747 133 386) that carries the code. When the visitor presses send, the ramani-leads Worker looks the code up at `GET /api/wa/<code>` and replies on WhatsApp with the result, or with a link that saves the download. The chat becomes a lead on the sheet with platform Ramani Tools and touchpoint Lead magnet, and the normal screening and BDM assignment follow.
- **Settings:** `TRACKER_URL` and `TRACKER_KEY` on this Pages project; the same key as `TOOLS_KEY` on the ramani-leads Worker. `/api/wa/<code>` only answers a request that carries that key. Codes last 14 days.
- **Ghala's own AI agent must stay off** on Ramani's WhatsApp number, or visitors get two replies.

## How we work

1. Baraka builds on a branch and opens a pull request that says what changed and how to test it.
2. Cloudflare builds a preview link for the pull request.
3. Calvin tests the preview, approves and merges to `main`, which deploys to the live site.
4. Calvin owns the secrets, the production database changes, Cloudflare Access and the domains.

**Recommended:** protect the `main` branch so that every change needs Calvin's approval.

## Still to do before going live

- [ ] Move the repo to Ramani's GitHub organisation, then reconnect Cloudflare Pages.
- [ ] Connect ramani.io: route `/tools/*` and `/resources` to this project (see the SEO plan), and verify `news.ramani.io` in Resend.
- [ ] Add the secrets: Claude API (only for Uliza Ramani and the optional `CALL_AI`, `SMS_AI`, `BRIEF_AI`; the sales pipeline runs on rules without it), Resend (`RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `EMAIL_FROM`), Ghala (`GHALA_SMS_KEY`, `GHALA_SENDER_ID`, `GHALA_WEBHOOK_SECRET`), Turnstile bot check (`TURNSTILE_SECRET`, Secret; the public site key is in `site/config.js`), SemaCall and `EMAIL_SECRET`.
- [ ] Run the database files on the production D1 database, in order, up to `db/schema_v11.sql` (importer profile, SemaCall hand off and BDM pings, then phone codes).
- [ ] Protect `/admin/*`, `/sales-desk.html`, `/api/brief*`, `/api/desk*`, `/api/profile/*`, `/api/semacall/push*`, `/api/semacall/send-sms*`, `/api/email/campaign*` and `/api/email/send-batch*` with Cloudflare Access, then set `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` (staff routes stay closed until then).
- [ ] Importer profile and BDM desk (see "Importer profile and the BDM desk" in `docs/BACKEND.md`): set `BDMS` (Francis first), `DIGEST_SECRET` and optionally `SEMACALL_LOOKUP_SECRET`; add the SemaCall webhook and Customer pipeline lookup; schedule the morning BDM SMS.
- [ ] Lead to SemaCall and BDM pings (see "Lead to SemaCall" in `docs/BACKEND.md`): all four BDMs in `BDMS` with phones and SemaCall agent ids; until SemaCall has a contacts API, BDMs use the SemaCall import file on the sales desk; then set `SEMACALL_PUSH = on`.
- [ ] SMS limits and phone codes (see "Phone codes" in `docs/BACKEND.md`): set `ALERT_EMAIL`; once Ghala SMS works, add `VERIFY_SECRET` and set `PHONE_OTP = on`.
- [ ] Remove the "test inbox" and "Prototype" notes from the tools pages once the live database is connected.
- [ ] Have compliance and Iain clear all finance wording ("subject to assessment").
