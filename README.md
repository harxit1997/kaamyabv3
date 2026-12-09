# Kaamyab

**Bolo, aur kaam pao.** Kaamyab gives a small staffing agency **one phone number that interviews
every caller by voice**, in **Marathi, Hindi or English**, any time of day. A worker with only a
keypad phone calls (or gives a missed call), says where they live and what work they want, picks
one of up to three matching jobs, answers the must-haves and role questions, hears the pay, shift
and "no fee" line read back, and gets an interview slot or another open job on the same call.
Each call becomes a reusable worker profile.

The agency gets a scorecard with a two-language transcript, fit % and intent % (computed by code
and labelled as estimates), and, as a paid feature, **soft leads** from workers who first called
other agencies (masked until the worker says yes on a call). **A person always makes the final
decision.**

The same engine also runs the original worker app: register with name and mobile number, browse
jobs and take a simulated call in the browser.

The demo agency is **QuickStaff, Pune**, hiring dark-store pickers, packers, security guards,
delivery riders and housekeeping staff. Languages: Hindi, Marathi and English. City: Pune.

---

## Quick start

```bash
docker compose up
```

Open **http://localhost:3000** (worker app) or **http://localhost:3000/admin** (recruiter).
**No `.env` file and no API keys are needed:** the app starts in **Demo mode** with 2 agencies, 11 jobs,
23 calls already played through the engine (Hindi, Marathi and English) and 14 workers in the
network for soft leads. Try the job link at http://localhost:3000/j/quickstaff/214.

Demo logins:
- **Recruiter:** `admin@quickstaff.in` / `kaamyab-admin` (shown on the login page until you set `ADMIN_PASSWORD`).
- **Worker:** any 10-digit Indian mobile number. Seeded worker: `98765 00001` (Ravi Kumar). There is
  no SMS provider, so the 4-digit code is shown on screen and filled in for you.

Without Docker (Node 22.13 or newer):

```bash
npm install
npm run build
npm start          # http://localhost:3000
```

To host it for free (Render + Neon) and test every flow, including real calls on your Sarvam
number, follow [docs/deploy-free.md](docs/deploy-free.md).

To turn on Sarvam (live voice and the LLM conversation), copy `.env.example` to `.env` and set
`SARVAM_API_KEY`. `GET /api/status` shows what is active. To reset the demo data, stop the app and
delete the `data/` folder.

## Demo mode vs live voice

| | Demo mode (no key) | Live voice (`SARVAM_API_KEY` set) |
|---|---|---|
| Listening | Browser speech recognition (`hi-IN`, `mr-IN`, `en-IN`). Use **Chrome** | Mic streamed to Sarvam **Saaras v4 realtime STT**; Sarvam's voice activity detection ends each answer |
| Speaking | Browser speech synthesis (Marathi uses the Hindi voice if no Marathi voice exists) | Sarvam **Bulbul** streaming voice, starts in about 0.3 s; the worker can **interrupt** |
| Understanding | Rule-based extraction and templates | **LLM conversation**: one `sarvam-105b-conversations` call per turn; the engine checks it and decides (below) |
| English in the transcript | For structured answers only | Sarvam translation for every answer |
| Always available | Yes/No buttons, "Talk to a person", typing | Same |

The badge in the corner shows **Live voice** or **Demo mode**. On a public link, a call over the
usage limits (below) or with the Sarvam credit used up runs in Demo mode instead of failing.

## The hiring line (real inbound calls)

The agency's Sarvam number is the product. A Sarvam Voice Agent answers it, but it does not run the
interview itself: on every turn it calls two Kaamyab tools, so the engine asks every question and
decides every outcome.

| Step | What happens |
|---|---|
| Call starts | Agent → `POST /api/voice/sarvam/start` with the caller's number → Kaamyab opens a call and returns the first line (greeting, "this call is recorded", "Kaamyab never asks for money") |
| Each turn | Agent → `POST /api/voice/sarvam/turn` with what the worker said → Kaamyab returns the next line, the language and whether the call is done |
| Call ends | Sarvam → `POST /api/webhooks/sarvam-inbound` → transcript and duration are saved; a call cut off mid-way becomes a call back |

Set `SARVAM_VA_TOOL_KEY`, `SARVAM_VA_AGENT_NUMBER` and `PUBLIC_URL`, then follow
[docs/sarvam-inbound.md](docs/sarvam-inbound.md) to paste the agent prompt and tools into the
Sarvam console. **Admin → Get candidates** shows whether the line is live. Outbound calls (Call me
on a job link, soft-lead calls) use the other `SARVAM_VA_*` settings
([docs/sarvam-voice-agent.md](docs/sarvam-voice-agent.md)). With no phone settings, every call
runs in the browser instead.

## How it works: the LLM converses, the engine decides

```
worker speaks
  -> speech-to-text (Saaras realtime, or the browser in Demo mode)
  -> engine builds the turn context: language, current step, missing and filled details,
     the job's facts, the last 8 turns, the retry count
  -> ONE call to sarvam-105b-conversations (strict JSON): intent, details with evidence, a reply
  -> engine checks every detail and the reply (deterministic guardrails)
  -> engine decides: must-haves, read-back, outcome, slot booking
  -> text-to-speech speaks the checked reply (or the engine's own line)
```

The model makes the call feel like a conversation: it understands messy answers ("Hadapsar mein
rehta hoon aur night shift chalega"), answers the worker's questions from the job's facts
("salary kitni milegi?"), asks a short clarifying question when an answer is vague ("Solapur Road
ke paas"), and acknowledges answers naturally. **It never decides anything.**

**Every detail the model reports is checked.** It counts only if its type is valid (yes/no, age
14–80, pay ₹1,000–₹2,00,000, a known Pune area via the fuzzy area table, a parseable date), its
confidence is at least 0.75, and its evidence really appears in what the worker said.
**"Nahi" never becomes "yes":** a "yes" is dropped if that part of the answer has a no-word, and on
the current question a "no" heard by the rules always wins. Details given ahead of time are kept and
filled in when the interview gets there; every must-have is still read back for confirmation.

**Every reply is checked before it is spoken.** At most 2 sentences and one question; any pay, hours,
place, job or PF fact must match the job; no promise of a job, no rejection wording, no questions
about religion, caste, family or marriage, no judging the answer, no assuming the worker's gender,
and it never claims to be a human (it is an automated assistant, as the greeting says). If a check
fails, the engine's own line for that question is spoken. Role questions are always asked word for
word. The greeting, read-back, offers, outcome and slot booking always use the engine's lines.

**Fallbacks.** On an API error, a 5 s timeout, unusable JSON or HTTP 402 (credit used up), that turn
runs on the rule-based classifier and templates, silently. A short filler ("जी, एक सेकंड।") plays if a
reply takes more than 1.5 s. `CONVERSATION_MODE=rules` switches the LLM conversation off (rules, plus
the `sarvam-105b` agent only when the rules can't parse a reply). With no key it is always rules.

Code: `server/engine/conversation.js` (turn context, schema, checks), `server/providers/sarvam-converse.js`
(the chat call), `server/prompts/interviewer_system.md` (system prompt).

### The interview engine

`server/engine/interview.js`: consent → area → shift → Aadhaar → age → **read-back** of the
must-haves → role question 1 → role question 2 → expected pay → joining date → the worker's
questions → slot booking.

- One short question per turn, in the call's fixed language. The language is never guessed.
- Low confidence: ask again in simpler words, then switch to a yes/no question.
- Only must-haves make someone "not fit": within 10 km, the shift, Aadhaar, 18 or older. Unclear
  role answers go to a person ("Needs review"). Accent, grammar and fluency are never scored.
- If a must-have fails, up to 2 other open jobs the worker already qualifies for are offered on the call.
- "Talk to a person" works at any moment, by voice or button. Silence: one repeat, then "call back".
- Every turn is saved (speaker, original text, English, confidence, timestamp); the transcript marks
  where the AI helped ("AI understood: hadapsar", "AI answer from job facts").

Areas are matched against 44 Pune localities in Devanagari and Roman spellings with fuzzy matching.
Distance is a straight-line estimate × 1.3.

## Usage limits on a public link

Each call is checked once, when the worker answers it. Over a limit it still runs, in Demo mode
(browser speech, rules, no Sarvam calls), with the **Demo mode** badge:

- `CALLS_PER_IP_PER_DAY` live calls per IP address per day (default **20**),
- `DAILY_SESSION_CAP` live calls per day in total (default **200**),
- after any Sarvam **HTTP 402** (credit used up), new calls run in Demo mode for 30 minutes.

Days follow India time. On Render the worker's IP comes from the proxy header (one hop is trusted
when `RENDER` is set, or set `TRUST_PROXY=1` behind another proxy). `GET /api/status` shows the limits.

## Tests and evaluation

```bash
npm test                                  # 69 unit tests, no network
npm run eval:conversation                 # test sentences through the real model (needs the key; about ₹0.20)
npm run eval:conversation -- --sample     # a full Hindi interview through the real model
```

The unit tests cover the extractors, interview outcomes, logins, the AI agent and phone webhook,
the usage limits, and the LLM conversation checks: a detail without matching evidence is rejected;
"nahi" never becomes "yes"; a reply with a wrong pay figure or two questions is replaced; claims to
be human are blocked. The 16 seeded workers always end the same way (9 fit, 2 rematched, 2 needs
review, 2 call back, 1 not fit).

In our live runs against `sarvam-105b-conversations` (Hindi, picker job in Hadapsar):
- model replies arrive in about 0.3–0.7 s, occasionally up to 2 s;
- the full sample interview finishes with an interview booked; job questions mid-call are answered
  from the job's facts ("तनख्वाह ₹16,500 महीना है") and the question is asked again;
- the checks caught a wrong pay figure, two-question replies, a reply claiming to be human, replies
  assuming the worker's gender, and details copied from earlier turns;
- about 1 reply in 3 is replaced by the engine's line, mostly for being longer than 2 sentences;
- about 1 turn in 10 the model's JSON is cut short; a narrow repair or the rules handle it.

## Environment variables

Copy `.env.example` to `.env` and fill in only what you have. Never commit `.env`. Every variable
is optional.

| Variable | Purpose |
|---|---|
| `SARVAM_API_KEY` | Live voice (Saaras, Bulbul), translation and the LLM conversation |
| `CONVERSATION_MODE` | `llm` (default with a key) or `rules` |
| `CALLS_PER_IP_PER_DAY`, `DAILY_SESSION_CAP` | Usage limits for a public link (defaults 20 and 200; 0 = no limit) |
| `TRUST_PROXY` | Proxy hops to trust for the worker's IP (default 1 on Render, 0 elsewhere) |
| `SARVAM_STT_MODEL`, `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER`, `SARVAM_AGENT_MODEL` | Optional overrides (defaults `saaras:v4`, `bulbul:v3`, `priya`, `sarvam-105b-conversations`) |
| `SARVAM_VAD_SILENCE_MS` | Silence that ends an answer (default 700 ms) |
| `SARVAM_REALTIME=off`, `SARVAM_AGENT=off` | Turn off the realtime socket (record-then-transcribe) or the AI agent in rules mode |
| `SARVAM_VA_TOOL_KEY`, `SARVAM_VA_AGENT_NUMBER`, `PUBLIC_URL` | The inbound hiring line ([docs](docs/sarvam-inbound.md)) |
| `SARVAM_VA_WEBHOOK_SIGNING_SECRET` | Optional: checks the `Sarvam-Signature` header on the inbound webhook |
| Other `SARVAM_VA_*` | Outbound phone calls and recordings through Sarvam Voice Agents ([docs](docs/sarvam-voice-agent.md)) |
| `ADMIN_AGENCY` | Which agency the admin login runs (default `quickstaff`) |
| `CALL_TOKEN_SECRET` | Signs the per-call token for job-link callers (random at each start when unset) |
| `LLM_PROVIDER`, `ANTHROPIC_API_KEY` | Optional: `anthropic` lets Claude write the one-line scorecard summary |
| `OPENAI_API_KEY` | Reserved; not used |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Recruiter login (demo account when unset; set a real password on a public link) |
| `COOKIE_SECURE` | `true` when served over HTTPS |
| `PORT`, `DATA_DIR`, `DB_FILE` | Server port (3000), database folder (`./data`) and optional database file path |
| `DATABASE_URL` | Hosted Postgres that keeps the data across restarts and redeploys (see below) |
| `OUTBOUND_ALLOW` | Numbers that may get a real outbound call (empty = none, `*` = any). Keeps a test deployment from ringing seeded demo numbers |
| `KEEP_AWAKE` | `off` stops the 10-minute self-ping on Render's free plan |

### Hosted Postgres

Set `DATABASE_URL` (for example Render Postgres, Neon or Supabase; add `?sslmode=require` for hosted
ones) to keep data across restarts. SQLite stays the fast working copy: at start the saved copy is
loaded from Postgres before any seeding, changes are saved every 5 seconds and on shutdown, and
`/api/status` shows the last save under `services.database`. If `DATABASE_URL` is set but Postgres
cannot be reached, the app refuses to start rather than run on empty data and save it over the real
copy. Run one instance at a time: when a new instance starts it takes over the saved copy, and the
older one stops saving. The whole database is saved as one row, which suits a pilot (thousands of
calls); a larger deployment should move the tables themselves to Postgres. Render's free Postgres
expires after 30 days, so it is for a demo window only.

Voice lines are cached in `data/tts-cache` so a repeated line costs no credit; `npm run tts:warm`
caches every fixed line once (about ₹10).

## Two logins

| | Who | How they log in | What they can do |
|---|---|---|---|
| **Worker app** `/` | Job seekers, phone-sized | Pick a language → mobile number → 4-digit code (name the first time). No password | See open jobs in their language (work, pay, hours, days off, location, openings), **Listen** to a job, opt in with **I want this job**, take the screening call, see **My jobs** and their interview pass |
| **Admin** `/admin` | Agency recruiter, laptop | Email + password | Today, jobs (paste a listing), get candidates, scorecards, soft leads, placements; export to CSV |
| **Job link** `/j/:agency/:num` | Anyone with the link | Worker login | Opens that job in the worker app (after login if needed). Workers without a smartphone call the hiring line instead |

| Route | Who | Screen |
|---|---|---|
| `/` | Everyone | Welcome: "I'm looking for work" or "Recruiter login" |
| `/login` | Logged out | Worker login: language → mobile number → code (+ name the first time) |
| `/jobs`, `/jobs/:id`, `/my`, `/account` | Worker | Job list, job details and "I want this job", My jobs, Account |
| `/call/:id/ringing`, `/call/:id`, `/call/:id/done` | That worker (or admin) | Incoming call, live interview, outcome |
| `/admin` (also `/admin/today`) | Admin | Today: calls, interviews, shortlisted, joined, calls by hour, needs-you list, jobs table |
| `/admin/jobs`, `/admin/jobs/new` | Admin | Jobs; new job from a pasted listing (fields fill themselves), with what callers will hear |
| `/admin/jobs/:id/share` | Admin | Get candidates: hiring number, job link, WhatsApp text in 3 languages, referral text, portals, soft-lead count |
| `/admin/jobs/:id/candidates` | Admin | Candidates by tab (Shortlisted, Needs review, Call back, Not fit) with the scorecard: must-haves with evidence, fit and intent, read-back, recording, transcript |
| `/admin/leads`, `/admin/jobs/:id/lead-requests` | Admin | Soft leads (masked, ranked by fit then intent) and what happened on each lead call |
| `/admin/placements` | Admin | Joiners, day-7 check-in, referral bonus due, lead packs used |
| `/admin/jobs/:id/dashboard` | Admin | The older per-job dashboard with filters and **Export CSV** |

Workers can change their language at any time. Sessions last 60 days for workers and 7 days for the
admin; five wrong admin passwords lock admin login from that IP for 10 minutes.

## Demo test run

1. Open http://localhost:3000/admin, log in, click **+ New job** and publish one (or use a seeded job).
2. In another browser or private window, open http://localhost:3000, pick **हिंदी**, **मराठी** or
   **English**, enter a mobile number, the code shown on screen and your name.
3. Open a job and tap **I want this job** (मुझे यह काम चाहिए / मला हे काम हवं आहे). The phone rings
   after 5 seconds: tap **Answer** and allow the microphone.
4. Answer out loud. Hindi: "हाँ जी" → "मुंढवा में" → "हाँ चलेगा" → "हाँ है" → "चौबीस साल" →
   (read-back) "हाँ सही है" → a short answer to each role question → "सोलह हज़ार" → "बुधवार से" →
   "नहीं" → "हाँ". Marathi: "हो" → "हडपसर" → "हो चालेल" → "हो आहे" → "पंचवीस" → "हो बरोबर" → … →
   "पंधरा हजार" → "उद्या" → "नाही" → "हो".
   With live voice, also try: "सोलापुर रोड के पास" (a clarifying question), "हडपसर में रहता हूँ और
   नाइट शिफ्ट भी चलेगा" (two answers at once), "पगार कितनी मिलेगी?" in the middle (answered, then the
   same question again).
5. You get an **Interview pass**; **My jobs** shows the booked slot.
6. In admin, open the job: the worker appears within seconds. Open the scorecard and transcript, or
   **Export CSV**.

Also try: a far area ("पिंपरी") for a **rematch** on the same call; "नहीं" to the night shift for a
day job; "इंसान से बात" / "माणसाशी बोलायचं" to reach a person; staying silent twice for **call back**.

## Project structure

```
server/
  index.js            Express app, routes, static hosting, usage limits at call start
  limits.js           calls per IP per day, daily cap, Demo mode after HTTP 402
  auth.js             admin password login, worker mobile + code login, cookie sessions
  service.js          apply / call lifecycle / LLM turn / views
  db.js               SQLite (node:sqlite) schema and queries
  pg-store.js         hosted Postgres copy (DATABASE_URL): load at start, save on change and on exit
  seed.js, seed-data.js   QuickStaff Pune jobs + 16 scripted candidates (played through the real engine)
  prompts.json        every line Kaamyab says, in hi / mr / en
  prompts/interviewer_system.md   system prompt for the LLM conversation
  roles.json          role templates and questions in hi / mr / en
  engine/             interview.js (state machine), conversation.js (LLM turn checks), extract.js,
                      scorecard.js, areas.js, i18n.js
  realtime.js         WebSocket bridge: browser mic -> Sarvam Saaras realtime STT
  voice-line.js       the inbound hiring line: Sarvam agent tools, webhook, recordings, agent prompt
  agency.js           agency screens: Today, listing parser, share kit, candidates, scorecard, job link
  network.js          soft leads, lead requests, contact reveal after a yes, billing log
  seed-v3.js          agencies, worker pool, soft leads and placements for the demo
  phone.js            outbound phone calls (Sarvam Voice Agents) and the webhook replay
  tts-warm.js         voice cache warm-up
  providers/          sarvam.js (STT/TTS, streaming), sarvam-converse.js (LLM turn), sarvam-agent.js
                      (rules-mode agent), sarvam-phone.js (Voice Agents), llm.js (optional Claude summaries)
  tests/              node:test unit tests
scripts/              eval-conversation.mjs, tts-warm.mjs, sarvam-check.mjs
web/src/              main.jsx (routes), auth.jsx, worker.jsx, callAuth.js (per-call token),
                      voice.js (Demo + record mode), realtime.js (Sarvam realtime voice),
                      i18n.js (hi / mr / en), styles.css + v3.css, screens/*, screens/agency/*
docs/                 current-state.md (repo map), sarvam-inbound.md, sarvam-voice-agent.md
```

**CSV export** on a job dashboard downloads one row per candidate with everything captured (contact,
language, job and any rematch, status, slot, must-haves, area and distance, answers in English and
the original language, pay, joining date, questions asked, review reasons, decision, summary). It
opens correctly in Excel, including Hindi and Marathi, and cells that look like formulas are neutralised.

## Known limitations

- **The model is not always consistent.** About 1 reply in 3 is replaced by the engine's own line
  (mostly too long), about 1 turn in 10 its JSON is cut short (repaired or handled by the rules), and
  it sometimes misses one of two answers given at once (the next question is then asked normally).
  The guardrails are word lists and rules: they catch the cases we tested, not every possible wording.
- Hindi, Marathi and English only, and Pune areas only. Other languages (for example Kannada) are
  not understood as answers.
- Usage counters are kept in memory and reset when the server restarts. Data is in SQLite unless
  `DATABASE_URL` is set; without it, a free host like Render resets the data on each redeploy.
- Billing for soft leads is record-only: lead packs and unlocks are logged, nothing is charged.
- The day-7 check-in is recorded by hand on Placements; no automatic call is placed yet.
- Worker login codes are shown on screen (no SMS gateway). Plug one in at `server/auth.js` (`startOtp`).
- One admin account, set through environment variables.
- The call happens in the browser unless the `SARVAM_VA_*` phone settings are set; the
  "Sent on WhatsApp" row is a mock-up. The inbound line is tested with simulated Sarvam requests;
  make one real test call after setting it up.
- Demo mode depends on the browser: Chrome supports the three languages (online); Firefox has no
  speech recognition, so it falls back to typing and buttons.
- The scorecard's call recording is a synthesised replay of the transcript; audio is not stored.
- Distances are straight-line estimates, not road routes. Interview slots are fixed per job; no
  calendar integration.
