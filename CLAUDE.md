# CLAUDE.md: Kaamyab

Read this file before every task. If anything older in the repo disagrees with it, this file wins.

## What Kaamyab is

Kaamyab gives a small staffing agency one phone number that interviews every caller by voice, in Marathi, Hindi or English, any time of day. Each call becomes a reusable worker profile.

- **Customer:** small agencies filling their own clients' jobs (security guards, housekeeping, facility staff, factory and warehouse helpers, waiters and kitchen staff, event staff), starting in Pune. Local shops, cafes and hotels with urgent needs (a new cafe needs waiters, one left and did not return) are served through the same flow.
- **Skilled trades:** barbers, cooks, carpenters, plumbers and electricians are a separate tab on Kaamyab leads. The only check shown is that the worker called from their own phone; no reference calls, trial shifts or ID badges.
- **End user:** a blue-collar worker who may have only a keypad phone and may not read English. The whole journey must work on one phone call. Nothing may require typing, an app or WhatsApp.
- **Not our model:** big-brand mandates, or paying agencies per placement (that is Vahan). Never build towards it. Local shops may request workers; workers never pay.

## Before you change anything

1. Read the repo: routes, the interview engine, voice adapters, the database layer and seed data. Write a short map to `docs/current-state.md` if it does not exist yet.
2. Keep the current stack unless a task below says to change it.
3. Make small steps. Run the app after each step and fix errors before moving on. Commit after each working step.

## Hard rules (the hackathon fails without these)

- `docker compose up` starts the app on port 3000 and shows the main screen.
- It starts with **no `.env` and no API keys**. Features that need a key show "key not set" and fall back to the browser-simulated call.
- `.env.example` lists every variable with placeholders. `.env` is in `.gitignore`. Never print, log or commit a key.
- The demo must work with keys (real phone call) and without keys (simulated call).

## Architecture rule: the LLM converses, the engine decides

- A model talks to the worker and extracts answers into a fixed JSON shape.
- Plain code decides everything that matters: must-have pass or fail, fit %, intent %, outcome, profile status and who appears in soft leads. Never let a model output a decision directly.
- Every decision has a unit test.

## The call (the product)

Steps, in order. One short question per turn.

1. **Greeting and trust.** Short, so the caller can cut in: the agent's name, the agency and the language question ("Namaste, main Riya, QuickStaff ke liye Kaamyab se. Aap Hindi, Marathi ya English, kis bhasha mein baat karenge?"). Right after the language, before the first question: the call is recorded, and **Kaamyab never asks for any money, not a single rupee**.
2. **Language.** The call starts in Hindi and asks "Hindi, Marathi or English?" by name, never by number. The caller can switch at any step ("Marathi mein bolo"): the engine switches and asks the same question again. Any other language ("Punjabi?") gets "Sorry, I only speak Hindi, Marathi and English".
3. **Job pick.** There is no job ID to remember. Ask where they live and what work they want, then read up to 3 matching open jobs of this agency (role, area, pay, no numbers) and let them choose by voice, by the work or area. A spoken 3-digit job number is also accepted, and "any job" is allowed. An area with no open job within reach: "Sorry, no job near you right now, we will call you when one comes up", then the general profile.
4. **Must-haves** for that job (distance from their area, dates for a short-term job, shift, Aadhaar, age; reading and police verification only if the job turns them on). Each is Must (a no fails), Preferred (asked, a no does not fail) or Off. Distance comes from the area they named; travel is not asked again.
5. **Role questions**, then expected pay and earliest join date.
6. **Generic intent questions,** asked on every call:
   - "Would you also do other work?" naming this agency's other open kinds of work.
   - "When can you start?"
7. **Worker's questions.** Answer only from the job record. Otherwise say "I will ask the agency" and flag it.
8. **Read-back.** Read pay, shift, days and "no fee" word for word from the job record. Save the worker's yes with a timestamp. If the worker corrects one item, re-ask only that item and repeat only that line. At any other step the caller can change an earlier answer (name, area, age) or ask about a job in the list; the engine changes it, says it back in one line and asks the question they were on again. A second "no" goes to review; never re-walk every must-have.
9. **Consent:** "Can we call you about other jobs? We stop once you get a job."
10. **Outcome:**
    - Fit → offer an interview slot.
    - Not fit → offer other open jobs that fit.
    - Unclear → needs review.
    - "Talk to a person" works at any step.

The steps run in order only while the caller follows them. At any step, even before the language, the caller may ask about the jobs ("any security jobs?", "what is in Wakad?", "how many jobs?", "is there food in the bouncer job?"): the engine answers from the agency's open jobs (work, area, pay, shift and the job's own facts). For anything else it answers fixed facts (who is calling, that it is an automated assistant, no fee, which kinds of work, Pune) or says plainly "Sorry, this information is not available, I will ask the agency" (noted for the agency). Questions about a picked job are answered from the job record. Nothing is made up (`generalAside`, `languageRequest`; tests in `server/tests/interruptions.test.js`).

**The simple flow (the recruiter rule):** Riya follows the questions in order while the caller answers them. At any point the caller may interrupt, any number of times. With a key, a model reads every turn before a job is picked, every paused turn, and every question after a pick (`server/engine/understand.js`, `server/prompts/understand_system.md`), with the facts of every open job (the jobs read out at the job list; the picked job after a pick). It only labels the turn and answers job questions; the engine acts on the label:
- a question about the jobs or the call: the model's answer from the facts, spoken only if every number and place is in the records and it is at most 2 sentences (`checkAnswer`); otherwise the engine's own answer from the records, or "Sorry, this information is not available, I will ask the agency" (noted for the agency);
- something Riya cannot do (another language, WhatsApp, a promise): "Sorry, I cannot do this";
- then "Shall we continue with the interview?" (`state.paused`). Yes goes on from the question that was left; no ends the call: "You can call this number any time for jobs" (outcome Call back). Answering the question they were on also goes on.
The model never picks a job, a language or an area for the caller, and its reading of an answer goes through the same rules. Without a key (or if the model fails) the same flow runs on the rules. Before a job is picked and while paused, Riya's lines are said as written (no rewording). Tests: `server/tests/understand.test.js`, `interruptions.test.js`.

A name is a fact: it is spoken as the caller said it and stored in Latin letters letter by letter (ऋषि is Rishi), never translated (`server/engine/romanize.js`). "Okay" or "haan ji" is never a name.

Never score accent, grammar or fluency. Low confidence means ask again in simpler words, then fall back to a yes/no question.

## Voice stack

- **Option A: Sarvam Voice Agents.**
  - Phone number at ₹59 per 30 days.
  - About ₹3.50 a minute, plus telephony.
  - Use the sarvam-docs MCP server (`https://docs.sarvam.ai/_mcp/server`) for exact APIs.
- **Option B: Exotel AgentStream + Gemini Live.**
  - Exotel's Voicebot applet streams call audio over a WebSocket to our server, which talks to the Gemini Live API.
  - Gemini Live does not return structured JSON, so run a separate extraction call for the engine.
- **Fallback (no keys):** the existing browser-simulated call (Web Speech API).
- All providers sit behind adapters. `GET /api/status` reports which are configured.

## Data

Use hosted Postgres. Render's free tier loses local files, including SQLite, on every restart or redeploy. Its free Postgres expires after 30 days, so it is for the demo window only.

Core tables (adapt names to the repo):

- `agencies`: name, city, hiring number.
- `jobs`: agency, client, role, area, pay, shift, days, openings, must-haves, 3-digit job number, status.
- `workers`: one row per phone number.
  - Name, language, area.
  - Roles interested in, years of experience, documents, expected pay, join date.
  - Consent for other jobs, with call ID and time.
  - Status: `available`, `interviewing`, `placed`, `not_looking`.
  - Last active date and source channel.
- `calls`: worker, job, language, recording path, transcript (speaker, original, English, confidence, time), outcome.
- `screenings`:
  - Must-have results with evidence.
  - Fit %, intent %, and the reasons for each score.
  - Read-back time.
  - Questions the worker asked.

Rules:

- A second call from the same number updates the same worker.
- When a worker joins a job, set status `placed` in the same transaction. Placed workers never appear in soft leads for any agency.
- A worker becomes `available` again only when they call and ask for work, or a check-in call finds they have left.
- Never show a worker's phone number in soft leads until they agree to the new job on a call.

## Soft leads from the Kaamyab network (paid feature)

An agency with a new job can request leads from the Kaamyab network: every worker open to work who never called this agency's hiring line. Workers who called the agency directly appear under its jobs, never in the network, and no screen says which agency a worker called.

- **Eligible:** consent for other jobs is yes and not withdrawn; status is `available`; active in the last 6 months; no open placement anywhere.
- **Shown:** first name and last initial, area and distance, roles, experience, languages, fit % and intent % for the new job. No phone number.
- **Unlock:** the agency picks workers and Kaamyab calls each one about the new job. The phone number and scorecard unlock only if the worker says yes on that call.
- **Billing:** anyone can see the leads; calling them is paid (see Pricing). Each network worker Kaamyab calls for a job uses 1 contact, and a network worker who says yes costs ₹499. Network yeses do not use the pack.
- **Code:** one tested function returns eligible, masked leads. A separate function reveals contact details, and only after the worker has accepted.

## Pricing (packs)

The agency pays for shortlisted candidates, not for calls. Rules live in `server/billing.js`, each with a test. Payments are recorded only for now.

- **Packs (30 days):** Starter ₹2,999 for 30 candidates, Growth ₹8,999 for 100, Pro ₹19,999 for 250. Free trial: 5 candidates and 20 calls in total.
- A candidate counts when the engine shortlists them. Callers who are not a fit, or who hang up, are free.
- Each pack includes 3 calls per candidate. Past the pack: ₹100 per extra candidate, ₹25 per extra call.
- Unused candidates carry over one period (never from the trial).
- A job where fewer than 1 in 3 callers pass gets a warning naming the must-have they fail most.
- **Contacts for the Kaamyab network** (`CONTACT_PLANS`, `callLeads` in `server/billing.js`): ₹100 for 10, ₹225 for 25, ₹399 for 50, each valid 30 days, oldest used first. Every agency also gets 3 free contacts once (`FREE_CONTACTS`), which never run out. Each network worker Kaamyab calls for a job uses 1 contact, whatever they answer (calling the same worker again for that job is free). Too few contacts left refuses the whole request (402). Each network worker who says yes costs ₹499 on the bill. Bought on the Plan page; Kaamyab leads shows the balance and a "Buy contacts" link.
- No referral bonuses and no day-7 check-in calls. Workers hear about jobs by word of mouth, posters, WhatsApp and Facebook; nobody can track who referred whom.

## Scores (computed by code)

- **Fit %** = must-haves met ÷ total must-haves.
- **Intent %** = rule-based signals from the answers:
  - wants this job;
  - can start within 7 days;
  - accepts the pay;
  - asked a question about the job;
  - finished the call;
  - open to similar roles.
  - Store each signal so the dashboard can show why.
- Label both as estimates in the UI.

## Screens

Agency (laptop):

The menu has six items: Today, Jobs, Callers, Kaamyab leads, Live engine, Plan (plus Post a job). (A shop login has Kaamyab leads, Call results and Plans; see below.)

- **Today:** real numbers for the last 7 days (calls answered and how many after office hours, shortlisted, interviews coming up, joined against openings), a needs-you list, upcoming interviews, open jobs with progress, the pack balance, and Wanted other work: the latest callers who wanted none of the open jobs, each opening their profile card, with See all opening Callers.
- **Jobs:** a "Hire from Kaamyab's network" card at the top whose Find workers button opens Kaamyab leads, then tabs Open and Closed. Callers who wanted none of the jobs are in the Callers view. Long-term rows show new calls since the last visit, shortlisted, needs review, interviews and filled against openings. Short-term cards show the dates, when it starts and how many said yes against the headcount.
- **New job (Post a job):** one short form (role, area, pay per month or per day, shift and timing, people needed, permanent, short-term or one event with dates). The role presets the rest, shown as "More details" lines that open to change: hours and benefits, each requirement Must, Preferred or Off, role questions (up to 3 per call; the agency can add its own question, translated with Sarvam and saved with the role for that agency's next job; it can delete its own added questions, and jobs already posted keep asking them), interview, languages, client. The role field searches every role; a role not in the list can be typed and added (`server/custom-roles.js`): its Hindi and Marathi names come from Sarvam transliteration, and the call asks two general questions about it. Pasting a listing is optional.
- **Share job:** the hiring number and ready-to-forward WhatsApp text. One screen only. No poster or QR designer.
- **Job applications and scorecard:** per job, tabs New, Shortlisted, Needs review, Call back, Not fit, Joined, with recording and transcript.
- **Calls for a job** ("See all calls for this job", `/admin/jobs/:id/lead-requests`): the workers Kaamyab called, in the same layout as the job's candidates; a row opens the same scorecard page. Until the worker says yes it is masked (first name and last initial, no number), and if the call did not reach the must-haves, fit, intent and must-haves come from their last call.
- **Kaamyab leads:** three step cards at the top (1 find a worker, 2 Kaamyab calls them with contacts left and Buy contacts, 3 pay only for a yes, ₹499), then tabs To call and Called: see results, a Role dropdown and a Last checked in filter (any time, 7 or 30 days, 3 or 6 months; it unticks anyone it hides), a table with tick boxes, Select all and "Call N selected workers" (each worker is called about the agency's open job for their work; none open means they cannot be ticked), and the picked worker's details on the right. Skilled and unskilled workers are one list (skilled trades such as cook or barber, and everyday work such as security guard or watchman, housekeeping, cleaner or sweeper, warehouse, delivery, hotel and shop helpers), with a Role dropdown grouped Skilled trades / Unskilled work; no tabs or chips. Find workers on the Jobs screen and "Pick workers" on Share job open it; old `/admin/jobs/network` and `/admin/leads?job=` links redirect here.
- **Worker history:** one worker's calls with this agency (calls they made, calls Kaamyab made for the agency, retries) and jobs joined, with a Back button. Calls to other agencies are never shown.
- **Callers** (`/admin/callers`, menu item after Jobs): every call to the hiring line, newest first, in two tabs, each showing only what its call asks. **Interested in a listed job:** job, must-haves met, distance, expected pay, can join, status; filters job, status, search; a row opens the caller under that job. **Wanted other work:** wants, experience, Aadhaar, age, expected pay, can join, more calls, how the call ended; a row opens their profile card, labelled "Wanted other work", never "Not fit". Today's "Wanted other work" card links to the second tab (`?tab=other`). `AllCallers.jsx`; `allCallers()`, `generalProfile()`, `jobCallFacts()` in `server/agency.js`. A caller who wanted other work never appears in this agency's Kaamyab leads; other agencies and shops see them in the network if they agreed to more calls.
- **Live engine** (`/admin/live`, `LiveEngine.jsx`): built for the demo, one call at a time; a new call clears the screen. A banner on top: live call or call ended, a running timer, caller, call type, start time, language, job, turns, checks, fallbacks, blocked lines, and the outcome at the end. Below it, two columns. Left and wider, the technical feed line by line, tagged by where it happens: Sarvam (HEARD with English under it, AI, SAID) and the Kaamyab engine (RULES in plain words, CHECK for each must-have with its evidence, CODE for fit and intent, FALLBACK when the rules took over); moments worth pointing at (a changed answer, a question for the agency, a guardrail block, a fallback) are marked orange. Right, the decisions: what the caller told us, must-haves checked by code, fit and intent, and the moments (a click jumps to the line). Server: `server/live.js` (in memory, server-sent events) and `server/engine/trace.js`; it only reports, never decides.
- **Plan:** the packs, what this period used, and how it is counted.

Shop or small business (`/shop/login`; a new cafe that needs people now, a salon, a kirana store):

- Mobile number + 4-digit code; the first time also the shop name and area. Three screens: **Kaamyab leads** (the same list, Role dropdown, Last checked in filter and step cards; only workers not called yet, no tabs), **Call results** (`/shop/calls`: everyone Kaamyab called for the shop, newest first, with what was offered and how it went; a row opens `/shop/calls/:id` with the offer, the answers, the number after a yes, and the call line by line; `ShopCalls.jsx`, `shops.callResults` / `callResult`) and **Plans** (contacts only, no candidate packs).
- No job to post: "Call N selected workers" opens a short form (pay, per month or day, timing for each kind of work picked, and needed from today, this week or next week). Kaamyab reads exactly that to the worker. It is saved as a private job of the shop (`private: true`), used only for its calls, never listed in the worker app, on a job link or on the hiring line.
- Every worker is from the network for a shop: 1 contact per worker called, ₹499 per yes, 3 free contacts. After a yes the Called tab shows the full name, number and a summary of the call. Code: `server/shop.js`, `/api/auth/shop/*`, `/api/shop/*`, `tests/shop.test.js`.

Worker:

- The phone call itself (the hiring line), for workers with any phone.
- The worker app for workers with a smartphone: choose language → mobile number + 4-digit code → name the first time → browse jobs → Listen → "I want this job" → the call in the browser → My jobs. A shared job link `/j/:agency/:num` opens that job in the app.

Design follows the unslop rules:

- Palette "Workwear" (chosen by the team): uniform navy `#1d2b44` for structure (job headers, main buttons, the interview pass), safety orange `#ef5b1c` with white text only for what is new or needs action (new calls, warnings, the live call's mic and progress), concrete white `#f4f2ed` pages, green only for good outcomes, night navy `#111a29` call screens.
- Every colour is a token on `:root` in `web/src/styles.css` (`--primary`, `--accent`, `--fill`, `--track`, `--call-*`, status pairs). Never hardcode a hex in CSS or JSX; add a token instead.
- Worker screens follow the layout of the original worker app.
- Instrument Sans, Mukta for Devanagari, IBM Plex Mono for numbers.
- No purple, no gradients or glows, no emoji, no exclamation marks.
- Touch targets of at least 48px on worker screens.

## Commands

Fill these in from the repo on first run and keep them current:

- Run: `docker compose up --build` (or `npm install`, `npm run build`, `npm start`; app on http://localhost:3000)
- Tests: `npm test` (node:test, no network)
- Lint: none set up; `npm run build` catches JSX errors
- Live LLM check (needs a key): `npm run eval:conversation`; whole off-script calls: `npm run eval:calls` (`-- --mode rules` without a key)
- Fresh demo data: stop the app, delete `data/`, start again (seed runs on an empty database)

## Do not

- Do not fine-tune models.
- Do not add brand mandates or per-placement payouts to agencies.
- Do not ask a worker for money, card details or OTPs, and do not let the agent promise anything that is not in the job record.
- Do not build poster generation.
- Do not commit secrets, real worker phone numbers or call recordings.

## Repo notes (how this codebase does the above)

`docs/current-state.md` is the full map. The short version:

- **Stack:** Node 24, Express, React with Vite, built-in `node:sqlite` (no native build) as the working copy. With `DATABASE_URL`, `server/pg-store.js` loads the saved copy from hosted Postgres at start and saves changes every 5 seconds and on shutdown; it refuses to start if Postgres is unreachable. Tests: `server/tests/pg-store.test.js`.
- **Engine:** `server/engine/interview.js` is the call state machine (pure `createState`, `start`, `respond`). `extract.js` holds the rule extractors; a "no" must never become "yes". `scorecard.js` and `scores.js` compute must-haves, fit and intent. Bot lines are in `server/prompts.json`, role questions in `server/roles.json`, all in hi, mr and en.
- **LLM converses, engine decides:** `CONVERSATION_MODE=llm` (default with a key) runs one sarvam-105b call per turn (`server/engine/conversation.js`, `providers/sarvam-converse.js`, `server/prompts/interviewer_system.md`). Its slots are validated and replayed through `respond()`; failures fall back to the rules. Then a second call words Riya's line (`speak`, `server/prompts/speaker_system.md`): it reacts to what the caller said and says the engine's line in its own words; `checkSpoken()` rejects any line that drops or adds a fact, and the engine's line is spoken instead (`SPEAK=off` turns it off). Off-script callers: `npm run eval:calls` (30 callers, works without a key on the rules); `server/tests/offscript.test.js` and `speak.test.js`. Full write-up: `docs/voice-engine.md`.
- **Hiring line (real inbound calls):** `server/voice-line.js`. A Sarvam Voice Agent on the agency number calls our tools `POST /api/voice/sarvam/start` and `/turn` (header `X-Kaamyab-Key`), so every turn runs through the engine. The end-of-call webhook is `/api/webhooks/sarvam-inbound`. Setup: `docs/sarvam-inbound.md`. Outbound (call-me, soft-lead calls): `server/phone.js`, `providers/sarvam-phone.js`.
- **Confirm calls (outbound agent):** the tick boxes and "Call to confirm" on a job's Applications page are removed at the user's request (as is "Call myself" on the scorecard); the engine and routes stay and run the lead calls. Originally: the agency ticked workers and Kaamyab called each from the one registered number (`SARVAM_VA_AGENT_NUMBER`, only numbers in `OUTBOUND_ALLOW`) and asks if they applied and are still free. `server/engine/confirm.js` decides (tests `server/tests/confirm.test.js`); `server/confirm-calls.js` writes `confirm_calls`, `candidates.availability` and the worker. The same Sarvam relay agent runs it (`cf-` call ids in `/api/voice/sarvam/start` and `/turn`). Without a phone line the recruiter runs it in the browser. Setup: `docs/sarvam-confirm-calls.md`.
- **Lead availability calls:** Every "Kaamyab calls them" (Kaamyab leads for agencies and shops; `callMadeLeads` in `server/index.js`) runs the same engine with `kind: 'lead'` (still looking? this job? start day?). `net.applyLeadAvailability` updates the lead, the worker (`workers.availability` = status + date checked) and the candidate. Hiring-line callers who want none of the jobs get the general profile (`g_*` steps in `interview.js`; `workers.wanted_work`, `work_history`). A lead not answered stays "calling" with Call now / Call again until 3 tries; without a phone line, or for a number not in `OUTBOUND_ALLOW`, "Play the call (demo)" runs it in the browser (`ConfirmCall.jsx`; shops use `/api/shop/confirm-calls/:id/*`).
- **Agency side:** `server/agency.js` (Today, Jobs board `jobsBoard`, All callers, paste-a-listing parser, share kit, candidates, scorecard), `server/network.js` (workers, soft leads, skilled trades `tradeLeads`, placements), `server/billing.js` (packs). Screens are in `web/src/screens/agency/`. One admin login = one agency (`ADMIN_AGENCY`).
- **Worker side:** two ways in. (1) The hiring line: call screen `web/src/screens/Call.jsx` at `/line/:id`, no login, a per-call token (`web/src/callAuth.js`, `callToken` in `server/service.js`). (2) The worker app (restored at the user's request): `Welcome.jsx` → `WorkerLogin.jsx` (`/login`) → `JobList.jsx` (`/jobs`) → `JobDetail.jsx` → `Ringing.jsx` → `Call.jsx` (`/call/:id`) → `Done.jsx`, plus `MyJobs.jsx` (`/my`) and `Account.jsx`; APIs `/api/auth/user/*` and `/api/w/*`. Job links `/j/:agency/:num` redirect into the app (`JobLinkRedirect.jsx`). Worker strings are in `web/src/i18n.js` (hi, mr, en).
- **Agency screens in English, Hindi or Marathi:** the recruiter picks the language at the top of every agency screen (and on the admin login). `web/src/screens/agency/lang.jsx` has `useT()` (`t('English text', { vars })`), `adminLocale()` for dates and the switch; translations are in `web/src/screens/agency/i18n/*.js`, keyed by the English text, with the shared words listed in `i18n/index.js`. Admin requests carry `X-Admin-Lang`; on the server `reqLang()` (`server/admin-lang.js`) gives the language, so role, area, shift and slot names and other server-built text follow it. Never translate a value the client uses as a key. `server/tests/admin-i18n.test.js` fails if a `t('...')` has no Hindi or Marathi.
- **Voice in the browser:** `web/src/voice.js` (Demo: Web Speech; record mode: `/api/stt`, `/api/tts`) and `web/src/realtime.js` + `server/realtime.js` (Sarvam realtime STT/TTS with barge-in).
- **Limits for a public link:** `server/limits.js`. Over a limit, a call runs fully in Demo mode.
- **Seed:** `server/seed.js` plays `seed-data.js` through the real engine; `seed-v3.js` adds agencies, workers, soft leads and placements. After changing prompts or extraction, delete `data/` and check the seeded outcomes.
- **Hidden features:** built but switched off for now (typing Hindi/Marathi in English letters; Callers was switched back on 12 Dec). Switches are in `web/src/features.js`; the list, with what each does and where its code is, is `docs/hidden-features.md`. Hide new features the same way and add a row.
- **Design tokens:** `:root` in `web/src/styles.css`; v3 layouts in `web/src/v3.css`.
- **City and languages:** Pune (areas in `server/engine/areas.js`); Hindi, Marathi and English only.
