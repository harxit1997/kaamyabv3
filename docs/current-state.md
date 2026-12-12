# Kaamyab: current state

A map of the repo as of v3 (December 2026). Read `CLAUDE.md` first; this file says where things live and what is done.

## Run it

| What | Command |
|---|---|
| Docker | `docker compose up --build` → http://localhost:3000 (no `.env` and no keys needed) |
| Local | `npm install`, `npm run build`, `npm start` (Node 22.13 or later; Docker uses Node 24) |
| Tests | `npm test` (106 tests, no network) |
| Live LLM eval | `npm run eval:conversation` (needs `SARVAM_API_KEY`) |
| Fresh demo data | stop the app, delete `data/`, start again |

Logins:

- **Agency:** `/admin`. The login is `ADMIN_EMAIL` / `ADMIN_PASSWORD`; when those are unset, the demo login shown on the page is used. One login runs one agency (`ADMIN_AGENCY`, default `quickstaff`).
- **Worker app:** `/`. Mobile number plus a 4-digit code.
- **Job-link callers:** no login. Each call carries a signed per-call token.

## Providers and modes

`GET /api/status` reports which providers are configured.

| Feature | Needs | Without it |
|---|---|---|
| Speech (STT, TTS, realtime) | `SARVAM_API_KEY` | Browser Web Speech (Demo mode) |
| LLM conversation (sarvam-105b) | `SARVAM_API_KEY`, `CONVERSATION_MODE` = `llm` (the default when a key is set) | Rule-based replies |
| **Inbound hiring line** (real calls to the agency number) | `SARVAM_VA_TOOL_KEY`, `SARVAM_VA_AGENT_NUMBER`, `PUBLIC_URL`, plus the agent set up in the Sarvam console (`docs/sarvam-inbound.md`) | The number is shown; calls run in the browser |
| Outbound calls (Call me, soft-lead calls) | All `SARVAM_VA_*` and `PUBLIC_URL` | "Play the call (demo)" runs it in the browser |
| Confirm calls (agency ticks workers, Kaamyab calls to check they applied and are still free) | All `SARVAM_VA_*`, `SARVAM_VA_TOOL_KEY`, `PUBLIC_URL`, and the number in `OUTBOUND_ALLOW` (`docs/sarvam-confirm-calls.md`) | "Run call with …" runs it in the browser, the recruiter answering for the worker |
| Durable data across redeploys | `DATABASE_URL` (hosted Postgres) | SQLite file in `DATA_DIR` only |
| Call recordings | `SARVAM_VA_API_KEY`, `SARVAM_VA_ORG_ID`, `SARVAM_VA_WORKSPACE_ID` | Transcript only |

## Server (`server/`)

| File | What it does |
|---|---|
| `index.js` | Express app and every route |
| `engine/interview.js` | The call state machine: greeting and trust, language, work and area, job pick (up to 3 matches, a spoken job number, or "any job"; the work question names only kinds of work with open jobs), a change of job at any step ("other than security", "leave this, any other job?": back to the list without that kind of work, or "we only have X; say yes, or tell us the work you want" and the wanted work is noted), must-haves, role questions, pay and join date, intent questions, the worker's questions, read-back of the terms, pool consent, outcome. Pure functions: `createState`, `start`, `respond`. |
| `engine/extract.js` | Rule extractors. A "no" never becomes "yes". |
| `engine/conversation.js` | LLM turn context, slot and reply validation (the LLM never decides) |
| `live.js`, `engine/trace.js` | **Live engine log.** `trace.js` compares the state before and after each turn and lists what the engine decided (area, jobs matched, job picked, each must-have with its evidence, read-back, consent, review flags); `live.js` keeps the last 400 events per agency in memory (seed replays and other old events are skipped, phones masked to the last 3 digits) and streams them to `/api/admin/live` (server-sent events, 20 s heartbeat). Emitted from `answerCall`, `submitTurn` (heard, model proposal or fallback, rules, engine diff, reply), `finalize` (fit and intent from the scorecard, outcome) and the lead/confirm calls in `confirm-calls.js`. Reports only; never decides. Tests: `tests/live.test.js` |
| `engine/scorecard.js`, `engine/scores.js` | Must-haves with evidence, fit %, intent % with stored signals |
| `voice-line.js` | **Inbound hiring line.** Sarvam agent tools `start` / `turn`, the end-of-call webhook (stores the transcript, closes cut-off calls as a call back, replays the agent's variables if the tools were never used), the recording proxy, and the agent prompt and setup text |
| `phone.js`, `providers/sarvam-phone.js` | Outbound calls through Sarvam Voice Agents |
| `engine/confirm.js`, `confirm-calls.js` | **Confirm calls.** The engine (applied? still free? start day, or call later?) decides confirmed, not available, not applied, person, unclear; `confirm-calls.js` creates, dials, runs and records them (`confirm_calls` table, `candidates.availability`, worker status) |
| `agency.js` | Agency screens: Today, paste-a-listing parser, share kit (WhatsApp text in 3 languages, job link), candidates by tab, scorecard, job link, call request |
| `network.js` | Soft leads: eligible masked leads, lead requests, contact reveal only after a yes, billing log (record only) |
| `service.js` | Jobs, sessions, workers, placements, per-call tokens |
| `shop.js` | Shops and small businesses: sign-up by mobile number, call requests without a posted job (a private job per set of terms), shop leads and Plans |
| `billing.js` | Packs: shortlisted candidates per 30 days, calls included, carry-over, extras, the fit-rate warning; contacts for the Kaamyab network (`CONTACT_PLANS`, `contactBalance`, `buyContacts`, `callLeads`: 1 contact per network worker called, ₹499 per network yes) (record only) |
| `pg-store.js` | Hosted Postgres (`DATABASE_URL`): loads the saved copy into SQLite at start (before seeding), saves the whole database as one row every 5 s when something changed and on SIGTERM/SIGINT, refuses to start if Postgres is unreachable, and stops saving if a newer instance takes over |
| `db.js` | `node:sqlite` schema: `jobs`, `candidates`, `turns`, `users`, `sessions`, `agencies`, `workers`, `placements`, `lead_requests`, `billing_events`, `line_stats`, `confirm_calls` |
| `auth.js`, `limits.js` | Logins; usage limits for a public link (over a limit, the call runs in Demo mode) |
| `realtime.js`, `providers/` | Sarvam realtime STT/TTS over WebSocket, the 105b chat calls, the rules-mode agent |
| `seed.js`, `seed-data.js`, `seed-v3.js` | Demo data played through the real engine, plus agencies, the worker pool, soft leads and placements |
| `prompts.json`, `roles.json`, `prompts/interviewer_system.md` | Bot lines and role questions in hi, mr and en; the LLM system prompt |

### Main routes

| Area | Routes |
|---|---|
| Public | `GET /api/status`, `GET /api/line/:slug/jobs/:num`, `POST /api/line/:slug/jobs/:num/call`, `POST /api/line/:slug/try` |
| Sarvam | `POST /api/voice/sarvam/start`, `POST /api/voice/sarvam/turn` (header `X-Kaamyab-Key`), `POST /api/webhooks/sarvam-inbound`, `POST /api/webhooks/sarvam-voice/:id`, `POST /api/webhooks/sarvam-confirm/:id` |
| Calls | `/api/sessions/:id/*`, allowed for that call's worker, the admin, or a per-call token |
| Agency | `/api/admin/*`, covering today, live (event stream), board (Jobs screen), parse-listing, jobs, jobs/:id/seen, share, trades, candidates, scorecards, soft-leads, lead-requests, placements, plan, contacts (buy), callers, billing and phone-line |
| Worker app | `/api/w/*` |

## Web (`web/src/`)

Agency screens and the admin login are in English, Hindi or Marathi, picked with the switch at the top of each screen (`screens/agency/lang.jsx`, translations in `screens/agency/i18n/*.js`). Admin API calls send `X-Admin-Lang`; the server reads it with `reqLang()` (`server/admin-lang.js`) for role, area, shift, slot names and other text it builds.

| Screen | Route | File |
|---|---|---|
| Today | `/admin` | `screens/agency/Today.jsx` |
| Jobs (Long-term, Short-term, Closed), New job (short form + "More details"; search or add any role via `GET/POST /api/admin/roles`, `server/custom-roles.js`) | `/admin/jobs`, `/admin/jobs/new` | `AgJobs.jsx`, `NewJobV3.jsx`, `RolePicker.jsx` |
| Get candidates | `/admin/jobs/:id/share` | `GetCandidates.jsx` |
| Applications (original job-dashboard layout: job header, four numbers, status tabs, one row per caller with phone) and the scorecard page (navy header, contact, must-have tiles, answers, the call) | `/admin/jobs/:id/candidates`, `/admin/jobs/:id/candidates/:cid`; `/admin/candidates/:id` for callers with no job | `Candidates.jsx`, `CandidatePage.jsx` |
| Hire from the Kaamyab network (card on the Jobs screen; `softLeads` in `server/network.js`) | `/admin/jobs/network?job=` (old `/admin/leads?job=` redirects here) | `HireNetwork.jsx`, `ForJob` in `SoftLeads.jsx` |
| Calls Kaamyab made for a job, in the candidates layout; a row opens the scorecard, masked until yes (`leadRequestsForJob` in `server/network.js`, `scorecard` in `server/agency.js` adds `profile`) | `/admin/jobs/:id/lead-requests` → `/admin/jobs/:id/candidates/:cid` | `LeadRequests.jsx`, `CandidatePage.jsx` |
| Kaamyab leads: Skilled trades, Unskilled trades (`tradeLeads(agency, { kind })` in `server/network.js`); calls to them | `/admin/leads`, `/admin/leads?view=unskilled`, `/admin/jobs/:id/lead-requests` | `SoftLeads.jsx`, `LeadRequests.jsx` |
| Worker history: one worker's calls with this agency (theirs, Kaamyab's for you, each retry) and jobs joined, with Back. Workers already called stay in Kaamyab leads with the call status; only "no answer" can be called again (`workerHistory`, `softLeads().called` in `server/network.js`) | `/admin/workers/:id` | `WorkerHistory.jsx` |
| Live engine: every call event by event (heard, model proposal or fallback, rules, must-have checks, code-computed scores, outcome); click a call to filter; pause and clear | `/admin/live` | `LiveEngine.jsx` (translations `i18n/live.js`) |
| All callers | `/admin/callers` | `AllCallers.jsx` |
| Plan (packs, contacts for the network) | `/admin/plan` (`#contacts`) | `Plan.jsx` |
| Shop login | `/shop/login` | `ShopLogin.jsx` |
| Shop: Kaamyab leads, Plans | `/shop/leads`, `/shop/plan` | `SoftLeads.jsx` (`ShopLeads`), `Plan.jsx` (`ShopPlan`) |
| Front door | `/`: "I'm looking for work" or "Recruiter login" | `screens/Welcome.jsx` |
| Worker app | `/login` (language → mobile + code → name), `/jobs`, `/jobs/:id`, `/my`, `/account` | `WorkerLogin.jsx`, `JobList.jsx`, `JobDetail.jsx`, `MyJobs.jsx`, `Account.jsx` |
| Job link (worker) | `/j/:agency/:num` opens that job in the worker app | `screens/JobLinkRedirect.jsx` (`JobLink.jsx`, the no-login page, is no longer routed) |
| The call | `/line/:id` (hiring line), `/call/:id/ringing` → `/call/:id` (worker app) | `Ringing.jsx`, `Call.jsx` |
| Result | `/line/:id/done`, `/call/:id/done` | `screens/Done.jsx` |

Supporting files:

- **Styles:** `styles.css` (tokens) and `v3.css` (v3 layouts). Workwear palette (navy `#1d2b44`, safety orange `#ef5b1c`, concrete white), all colours as tokens on `:root`; Instrument Sans, Mukta and IBM Plex Mono.
- **Worker strings:** `i18n.js`.
- **Call voice:** `voice.js` and `realtime.js`.

## Checked by hand (December 2026)

Agency side:

- Today, New job (paste a listing → fields fill → publish job 218), and Get candidates.
- Candidates and the scorecard for job 214: fit and intent are labelled as estimates, and the read-back time is shown.
- A job's candidates → More candidates → call one → lead requests → "Play the call (demo)" → the worker says yes → the lead unlocks with its phone number and scorecard.
- Joined tab on a job; Plan → choose a pack.

Worker side:

- The job link on a 375px phone → Call me → `/line` call (language buttons, trust card) → answers → terms slip → pool consent → Done, with the interview pass, and the pool card.

Inbound phone line:

- Covered by `server/tests/voice-line.test.js`: tool keys, signatures, a full call, a cut-off call, variable replay, and a "no" that stays a no.
- Not yet tried on a live Sarvam number. Follow `docs/sarvam-inbound.md` and make one test call.

## Not done yet

- **Tables in Postgres.** With `DATABASE_URL`, Postgres keeps a whole copy of the database in one row (checked against a real Postgres: data survives a crash and an empty disk, an unreachable Postgres stops the start, a second instance takes over). That suits a pilot. For a large deployment, move the tables themselves to Postgres.
- **Exotel + Gemini Live (Option B).** Not built; Sarvam is the only phone provider.
- **Check-in calls on day 7.** Placements are recorded and can be checked in by hand; no automatic call is placed.
- **Billing.** Record only, by design: lead-pack and on-joining events are logged, and nothing is charged.
- **Lint.** None is set up.
- **Pricing change.** Proposed (hiring line free for 20 calls a month, ₹1,999 new-site push, ₹199 per worker who says yes) but not built; the packs in `billing.js` still apply.
- **Shop owner login.** Shops are served through an agency login today; no separate shop screens.
