# Kaamyab

**Bolo, aur kaam pao.** Kaamyab is a voice-first AI interviewer for blue-collar hiring in India.
Workers register with only their name and mobile number, choose **Hindi, Marathi or English**,
browse jobs with clear pay, hours and location, and tap the one they want. Kaamyab then "calls"
them, runs a five-minute spoken screening interview in their language, reads the key answers back
for confirmation, then books an interview slot or offers another open job on the same call.
The recruiter gets a scorecard with a two-language transcript. **A person always makes the final
decision.**

The demo agency is **QuickStaff, Pune**, hiring dark-store pickers, packers, security guards,
delivery riders and housekeeping staff. Languages: Hindi, Marathi and English. City: Pune.

---

## Quick start

```bash
docker compose up
```

Open **http://localhost:3000** (worker app) or **http://localhost:3000/admin** (recruiter).
**No `.env` file and no API keys are needed:** the app starts in **Demo mode** with 6 jobs and 16
seeded workers who have already had their calls (6 Hindi, 6 Marathi, 4 English).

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

**Real phone calls (Sarvam Voice Agents)** are wired in and switch on with the `SARVAM_VA_*`
settings: the ringing screen then offers **Call my phone instead**, and the end-of-call webhook is
replayed through the same engine. See [docs/sarvam-voice-agent.md](docs/sarvam-voice-agent.md).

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
| `SARVAM_VA_*`, `PUBLIC_URL` | Real phone calls through Sarvam Voice Agents ([docs](docs/sarvam-voice-agent.md)) |
| `LLM_PROVIDER`, `ANTHROPIC_API_KEY` | Optional: `anthropic` lets Claude write the one-line scorecard summary |
| `OPENAI_API_KEY` | Reserved; not used |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Recruiter login (demo account when unset; set a real password on a public link) |
| `COOKIE_SECURE` | `true` when served over HTTPS |
| `PORT`, `DATA_DIR` | Server port (3000) and database folder (`./data`) |

Voice lines are cached in `data/tts-cache` so a repeated line costs no credit; `npm run tts:warm`
caches every fixed line once (about ₹10).

## Two logins

| | Who | How they log in | What they can do |
|---|---|---|---|
| **Worker app** `/` | Job seekers, phone-sized | Pick a language → mobile number → 4-digit code (name the first time). No password | See open jobs in their language (work, pay, hours, days off, location, openings), **Listen** to a job, opt in with **I want this job**, take the screening call, see **My jobs** and their interview pass |
| **Admin** `/admin` | Recruiter, laptop | Email + password | Post, close and reopen jobs; see each job's candidates with contact details, filters and scorecards; export to CSV |

| Route | Who | Screen |
|---|---|---|
| `/` | Everyone | Welcome: "I'm looking for work" or "Recruiter login" |
| `/login` | Logged out | Worker login: language → mobile number → code (+ name the first time) |
| `/jobs`, `/jobs/:id`, `/my`, `/account` | Worker | Job list, job details and "I want this job", My jobs, Account |
| `/call/:id/ringing`, `/call/:id`, `/call/:id/done` | That worker (or admin) | Incoming call, live interview, outcome |
| `/admin/jobs` (also `/admin`) | Admin | Jobs home: Open / Closed tabs, search, filters, sort |
| `/admin/jobs/:id` | Admin | One job's candidates: Fit / Review / Rematched / Call back / Not fit filters, phone, Call and WhatsApp buttons, **Export CSV** |
| `/admin/jobs/new` | Admin | Post a job: role, area, shift, working days, pay, perks, notes, must-haves, role questions, 1–4 interview slots, languages |
| `/admin/candidates/:id` | Admin | Scorecard: contact card, must-haves, answers, transcript, confirm / not fit |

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
  seed.js, seed-data.js   QuickStaff Pune jobs + 16 scripted candidates (played through the real engine)
  prompts.json        every line Kaamyab says, in hi / mr / en
  prompts/interviewer_system.md   system prompt for the LLM conversation
  roles.json          role templates and questions in hi / mr / en
  engine/             interview.js (state machine), conversation.js (LLM turn checks), extract.js,
                      scorecard.js, areas.js, i18n.js
  realtime.js         WebSocket bridge: browser mic -> Sarvam Saaras realtime STT
  phone.js            real phone calls (Sarvam Voice Agents) and the webhook replay
  tts-warm.js         voice cache warm-up
  providers/          sarvam.js (STT/TTS, streaming), sarvam-converse.js (LLM turn), sarvam-agent.js
                      (rules-mode agent), sarvam-phone.js (Voice Agents), llm.js (optional Claude summaries)
  tests/              node:test unit tests
scripts/              eval-conversation.mjs, tts-warm.mjs, sarvam-check.mjs
web/src/              main.jsx (routes), auth.jsx, worker.jsx, voice.js (Demo + record mode),
                      realtime.js (Sarvam realtime voice), i18n.js (hi / mr / en), screens/*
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
- Usage counters are kept in memory and reset when the server restarts. Data on a free host like
  Render also resets on each redeploy.
- Worker login codes are shown on screen (no SMS gateway). Plug one in at `server/auth.js` (`startOtp`).
- One admin account, set through environment variables.
- The call happens in the browser unless the `SARVAM_VA_*` phone settings are set; the
  "Sent on WhatsApp" row is a mock-up.
- Demo mode depends on the browser: Chrome supports the three languages (online); Firefox has no
  speech recognition, so it falls back to typing and buttons.
- The scorecard's call recording is a synthesised replay of the transcript; audio is not stored.
- Distances are straight-line estimates, not road routes. Interview slots are fixed per job; no
  calendar integration.
