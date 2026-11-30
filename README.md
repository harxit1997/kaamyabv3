# Kaamyab

**Bolo, aur kaam pao.** Kaamyab is a voice-first AI interviewer for blue-collar hiring in India.
Workers register with only their name and mobile number, choose **Hindi, Marathi or English**,
browse jobs with clear pay, hours and location, and tap the one they want. Kaamyab then "calls" them, runs a five-minute
spoken screening interview in **Hindi, Marathi or English**, reads the key answers back for
confirmation, then books an interview slot or offers another open job on the same call.
The recruiter gets a scorecard with a two-language transcript. A person always makes the final decision.

With a Sarvam key the call is a **realtime Sarvam voice agent**: streaming speech recognition with
end-of-speech detection, streaming voice the worker can interrupt, and `sarvam-105b-conversations`
to understand free-form answers and answer the worker's own questions. Real phone calls through
**Sarvam Voice Agents** are wired in and switch on with their settings ([docs/sarvam-voice-agent.md](docs/sarvam-voice-agent.md)).
Without keys the call runs in the browser in Demo mode. The demo agency is **QuickStaff, Pune**,
hiring dark-store pickers, packers, security guards, delivery riders and housekeeping staff.

---

## Quick start

```bash
docker compose up
```

Open **http://localhost:3000** (worker app) or **http://localhost:3000/admin** (recruiter).
No `.env` file and no API keys are needed: the app starts in **Demo mode** with 6 jobs and 16
seeded workers who have already had their calls (6 Hindi, 6 Marathi, 4 English).

## Two logins

| | Who | How they log in | What they can do |
|---|---|---|---|
| **Worker app** `/` | Job seekers (end users), phone-sized | Pick a language → mobile number → 4-digit code. The first time, they also give their name. No password to remember. | See all open jobs in their language (role, what the work is, pay, working hours, days off, location, openings), tap **Listen** to hear a job read aloud, opt in with **I want this job**, take the screening call, see **My jobs** and their interview pass |
| **Admin** `/admin` | Recruiter (laptop) | Email + password | Post, close and reopen jobs; open any job to see its candidates with contact details, filters and scorecards; export a job's candidates to CSV |

Demo credentials:
- **Admin:** `admin@quickstaff.in` / `kaamyab-admin` (shown on the login page until you set `ADMIN_PASSWORD`).
- **Worker:** any 10-digit Indian mobile number. Seeded worker: `98765 00001` (Ravi Kumar). The prototype has no SMS provider, so the 4-digit code is shown on screen and filled in for you.

### Routes

| Route | Who | Screen |
|---|---|---|
| `/` | Everyone | Welcome: "I'm looking for work" or "Recruiter login" (logged-in workers go straight to `/jobs`) |
| `/login` | Logged out | Worker login and registration: language → mobile number → code (+ name the first time) |
| `/jobs`, `/jobs/:id`, `/my`, `/account` | Worker | Job list, job details and "I want this job", My jobs, Account (name, number, language, log out) |
| `/logout` | Worker | Asks "Do you want to log out?", then "You're logged out" with "Log in again" |
| `/call/:id/ringing`, `/call/:id`, `/call/:id/done` | That worker (or admin) | Incoming call, live interview, outcome |
| `/admin/login` | Logged out | Recruiter login (email + password) |
| `/admin/jobs` (also `/admin`) | Admin | Jobs home: **Open / Closed** tabs, search, role / area / language filters, sort. Open jobs are tiles; closed jobs are a compact, paginated table |
| `/admin/jobs/:id` | Admin | One job's dashboard: applied / called back / booked / to review, Fit / Review / Rematched / Call back / Not fit filters, name or mobile search, every candidate with phone, Call and WhatsApp buttons, **Export CSV** |
| `/admin/jobs/new` | Admin | Post a job: role, area, shift type with start / end time pickers, working days (any combination of Mon–Sun), pay, perks, notes, must-haves, role questions, 1–4 interview slots (day + time), languages |
| `/admin/candidates/:id` | Admin | Scorecard: contact card, must-haves, answers, transcript, confirm / not fit |
| `/admin/logout` | Admin | Signs out and shows "You're signed out" |

Opening a protected page while logged out goes to the right login screen and comes back afterwards.
Opening a login screen while already logged in goes straight on. If a session expires mid-use, the
person is sent to the login screen with a message. Logging out deletes the session on the server, so
an old cookie stops working at once. Sessions last 60 days for workers and 7 days for the admin.
Five wrong admin passwords lock admin login from that IP for 10 minutes. A worker can request a new
code once every 30 seconds.

Workers can change their language at any time from the header. Their choice is remembered on the phone and on their account, and the screening call uses it.

Without Docker (Node 22.13 or newer):

```bash
npm install
npm run build
npm start          # http://localhost:3000
```

Development with hot reload: `npm run dev` (API on :3000) and `npm run dev:web` (UI on :5173).
Tests: `npm test`.

To reset the demo data, stop the app and delete the `data/` folder.

## Demo mode vs the Sarvam voice agent

| | Demo mode (default, no keys) | Sarvam voice agent (`SARVAM_API_KEY` set) |
|---|---|---|
| Listening | Browser speech recognition in the call's language (`hi-IN`, `mr-IN`, `en-IN`). Use **Chrome**. | The mic streams continuously (16 kHz PCM over a WebSocket, relayed by the server) to Sarvam **Saaras v4 realtime STT**. Sarvam's voice activity detection ends each answer; partial transcripts show live |
| Speaking | Browser speech synthesis. If there is no Marathi voice, Marathi is read with the Hindi voice (same script) | Sarvam **Bulbul** streaming TTS: audio starts in about 0.3 s. The worker can **interrupt**; Kaamyab stops and listens |
| Understanding | Rule-based extraction | **LLM conversation** (default): one **sarvam-105b-conversations** call per turn understands the answer in context, answers job questions and phrases the reply; the engine checks it and decides (see below). With `CONVERSATION_MODE=rules`: rules first, and the AI agent only when they can't parse a reply |
| English gloss in transcript | For structured answers (area, age, pay, dates, yes/no); free answers stay in the original language | Sarvam translate for every answer |
| Fallbacks | Yes/No buttons, "Talk to a person" button, and typing are always available | Same; if the realtime socket fails the call falls back to record-then-transcribe |

The AI never decides fit or not fit. It only turns free speech into answers the rules can check,
and every must-have is still read back for confirmation. The recruiter's transcript marks each turn
the AI helped with ("AI understood: hadapsar", "AI answer from job facts").

**Real phone calls (Sarvam Voice Agents).** When the `SARVAM_VA_*` settings are present, the ringing
screen offers **Call my phone instead**. Sarvam rings the worker's number, and the end-of-call
webhook is replayed through the same engine. Setup, the agent prompt and the variables are in
[docs/sarvam-voice-agent.md](docs/sarvam-voice-agent.md).

The badge in the top-right corner shows which mode is active. `GET /api/status` reports which services are configured.

Spoken lines (streamed and non-streamed) are cached in `data/tts-cache`, so a line Kaamyab has said
once costs no Sarvam credit the next time. The short "one second" filler is cached at start-up;
`npm run tts:warm` caches every fixed template line in all three languages (about ₹10 of credit once).

### LLM conversation: "the LLM converses, the engine decides"

With a Sarvam key, `CONVERSATION_MODE` defaults to `llm`. Each candidate turn:

1. Speech-to-text gives the transcript.
2. The engine builds a turn context: language, current step, missing and filled slots, the job's
   facts (role, duties, location, shift, pay, PF, documents, working days, perks), the last 8 turns
   and the retry count. The system prompt is `server/prompts/interviewer_system.md`.
3. One call to `POST https://api.sarvam.ai/v1/chat/completions` (`sarvam-105b-conversations`,
   non-thinking, temperature 0.3, max 400 tokens, 5 s timeout, strict `json_schema`) returns a
   TurnResult: intent, job question topic, slots with confidence and evidence, and the reply.
4. The engine checks it (`server/engine/conversation.js`):
   - A slot counts only if its type is valid (yes/no, age 14–80, pay ₹1,000–₹2,00,000, a known Pune
     area via the fuzzy area table, a parseable date), its confidence is at least 0.75 and its
     evidence really appears in the transcript. A "yes" is dropped if that part of the answer has a
     no-word: "nahi" never becomes "yes". Details given ahead of time ("Hadapsar, and night shift is
     fine") are kept and filled in when the interview reaches them.
   - Must-haves, the read-back, the outcome (fit, not fit + rematch, needs review) and the slot
     booking are decided only by the engine's existing rules.
   - The reply must be at most 2 sentences with at most one question; any pay, hours, place, job or
     PF fact must match the job; no promise of a job, no rejection wording, no questions about
     religion, caste, family or marriage, no judging the answer. Otherwise the engine's template is
     spoken. If the reply's question is not about the pending step, its statements are kept and the
     engine's own question is asked. Role questions are always asked word for word.
5. Text-to-speech speaks the result. While waiting, the screen shows "Thinking…"; after 1.5 s a short
   cached filler ("जी, एक सेकंड।") plays.

On an API error, a timeout, invalid JSON or HTTP 402 (credits used up) the turn runs on the
rule-based classifier and templates, silently. (One narrow repair is tried first: about 1 turn in 10
the model stops right after a complete value and pads with whitespace; closing the object is then
enough, and the result still goes through every check.) `CONVERSATION_MODE=rules` keeps the earlier
behaviour (rules, plus the AI agent when they miss). With no key the app is always in rules mode.

Tests: `server/tests/conversation.test.js`. Live evaluation against the real model:
`npm run eval:conversation` (needs `SARVAM_API_KEY` in `.env`; about ₹0.20 a run), and
`npm run eval:conversation -- --sample` for a full Hindi sample interview.

## Environment variables

Copy `.env.example` to `.env` and fill in only what you have. Never commit `.env`.

| Variable | Purpose |
|---|---|
| `SARVAM_API_KEY` | Turns on the Sarvam voice agent (realtime STT, streaming TTS, `sarvam-105b-conversations`, translation) |
| `SARVAM_STT_MODEL`, `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER`, `SARVAM_AGENT_MODEL` | Optional overrides (defaults `saaras:v4`, `bulbul:v3`, `priya`, `sarvam-105b-conversations`) |
| `SARVAM_VAD_SILENCE_MS` | Silence that ends an answer (default 700 ms) |
| `SARVAM_REALTIME=off`, `SARVAM_AGENT=off` | Turn off the realtime socket (record-then-transcribe) or the AI agent (rules only) |
| `CONVERSATION_MODE` | `llm` (default with a key: one Sarvam chat call per turn, the engine decides) or `rules` |
| `SARVAM_VA_*`, `PUBLIC_URL` | Real phone calls through Sarvam Voice Agents. See [docs/sarvam-voice-agent.md](docs/sarvam-voice-agent.md) |
| `LLM_PROVIDER` | `anthropic` to let Claude write the one-line scorecard summary. Leave empty to use rules |
| `ANTHROPIC_API_KEY` | Used when `LLM_PROVIDER=anthropic` |
| `OPENAI_API_KEY` | Reserved; not used by this prototype |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Recruiter login. Defaults to the demo account when unset |
| `COOKIE_SECURE` | `true` when served over HTTPS, so login cookies are marked Secure |
| `PORT`, `DATA_DIR` | Server port (3000) and database folder (`./data`) |

The LLM only writes summaries. It never decides fit or not fit.

## Demo test run (admin posts → worker opts in → call → pass → dashboard)

1. Open http://localhost:3000/admin and log in with the demo admin account.
2. Click **+ New job**, choose a role and area, check pay, hours, days, openings and notes, then click **Publish job and get apply link**.
3. In another browser (or a private window), open http://localhost:3000. Pick **हिंदी**, **मराठी** or **English**, enter a mobile number, then the code shown on screen and your name.
4. You see all open jobs in your language. Tap **Listen** to hear one, or tap a job to see the full details, then tap **I want this job** (मुझे यह काम चाहिए / मला हे काम हवं आहे).
5. After a 5-second countdown the phone rings. Tap **Answer** and allow the microphone.
6. Answer out loud. Sample Hindi answers: "हाँ जी" → "मुंढवा में" → "हाँ चलेगा" → "हाँ है" → "चौबीस साल" → (read-back) "हाँ सही है" → a short answer for each role question → "सोलह हज़ार" → "बुधवार से" → "नहीं" → "हाँ".
   Sample Marathi answers: "हो" → "हडपसर" → "हो चालेल" → "हो आहे" → "पंचवीस" → "हो बरोबर" → … → "पंधरा हजार" → "उद्या" → "नाही" → "हो".
7. You get an **Interview pass**. **My jobs** now shows the booked slot.
8. In admin **Jobs**, open that job (click the tile or **Review**). The worker appears with phone number, status and score within 4 seconds. Click them for the scorecard and transcript, or **Export CSV** for everyone.

Things to try: give an area far away (for example "पिंपरी") to see a **rematch** on the same call. Say "नहीं" to the night shift to be offered a day job. Say "इंसान से बात" or "माणसाशी बोलायचं" to reach a person. Stay silent twice for **call back**. Close a job in the admin **Jobs** page and it disappears from the worker app.

## How it works

```
Browser (React + Vite)                       Server (Node + Express, one container, port 3000)
 ├─ Recruiter: dashboard, jobs, new job,      ├─ /api/*            JSON API
 │  scorecard                                 ├─ engine/interview  state machine (the core)
 └─ Candidate: apply, ringing, live call,     ├─ engine/extract    yes/no, numbers, Pune areas, dates, intents
    outcome                                   ├─ engine/scorecard  scorecard + one-line summary
      │  speech in/out                        ├─ prompts.json      every line Kaamyab says, in hi / mr / en
      ▼                                       ├─ roles.json        role templates + questions in hi / mr / en
  Web Speech API (Demo)  ── or ──►            ├─ realtime.js       WS /api/sessions/:id/live <-> Saaras realtime STT
  mic -> WS (PCM) + /api/tts/stream (Sarvam)  ├─ providers/        Sarvam STT/TTS, sarvam-105b agent, Voice Agents, Claude
                                              ├─ phone.js          Sarvam Voice Agents call + webhook replay
                                              └─ SQLite (node:sqlite) in ./data, seeded on first start
```

**Interview engine** (`server/engine/interview.js`): consent → area → shift → Aadhaar → age →
**read-back** of the must-haves → role question 1 → role question 2 → expected pay → joining date →
candidate's questions → slot booking. Rules:

- One short question per turn, in the call's fixed language. The language is never guessed.
- Each answer is extracted with a confidence score. If confidence is low, Kaamyab asks again in simpler words, then switches to a yes/no question.
- A "no" is never recorded as "yes". Answers that mix negative and positive words count as "no" or "unclear".
- Only must-haves can make someone "not fit". Unclear role answers go to a person ("Needs review"). Accent, grammar and fluency are never scored.
- If a must-have fails, up to 2 other open jobs the candidate already qualifies for are offered on the call.
- "Talk to a person" works at any moment, by voice or button. Silence: one repeat, then "call back".
- Every turn is saved (speaker, original text, English, confidence, timestamp).

Areas are matched against a table of 44 Pune localities, in Devanagari and Roman spellings and with
fuzzy matching. Distance to the job site is estimated from coordinates. The must-have is "within 10 km".

## Project structure

```
server/
  index.js            Express app, routes (public, /api/w worker, /api/admin, call), static hosting
  auth.js             admin password login, worker mobile + one-time-code login, cookie sessions
  service.js          apply / call lifecycle / views
  db.js               SQLite schema and queries
  seed.js, seed-data.js   QuickStaff Pune jobs + 16 scripted candidates (played through the real engine)
  prompts.json        trilingual prompts
  roles.json          role templates and questions
  engine/             interview.js, extract.js, scorecard.js, areas.js, i18n.js
  realtime.js         WebSocket bridge: browser mic -> Sarvam Saaras realtime STT
  phone.js            real phone calls (Sarvam Voice Agents) and the webhook replay
  providers/          index.js, sarvam.js (STT/TTS, streaming), sarvam-agent.js (sarvam-105b-conversations),
                      sarvam-phone.js (Voice Agents outbound), llm.js (optional Claude summaries)
  tests/              node:test unit tests (extraction + interview outcomes)
web/
  index.html, src/main.jsx (routes), auth.jsx (login state + guards), worker.jsx (worker app parts),
  styles.css (design tokens), voice.js (Demo + record mode), realtime.js (Sarvam realtime agent), i18n.js (hi / mr / en UI text), screens/*
```

### CSV export

**Export CSV** on a job dashboard downloads one row per candidate with everything Kaamyab captured: name, mobile, language, the job they applied for and any rematch, status, interview slot, must-haves met, area and distance, shift / Aadhaar / age answers, both role questions with English and original-language answers, expected pay, joining date, questions asked, review reasons, recruiter decision, summary and timings. It exports the current filter (for example only "Fit"). The file opens correctly in Excel, including Hindi and Marathi text, and cells that look like formulas are neutralised.

## Known limitations

- Worker login codes are shown on screen because no SMS gateway is connected. Plug in an SMS provider in `server/auth.js` (`startOtp`) before real use.
- There is one admin account, configured through environment variables. There are no multiple recruiters or roles yet.
- Job perks (uniform, canteen, petrol allowance and so on) and role descriptions are pre-translated into Hindi, Marathi and English. The admin's optional free-text note is shown in the worker's language when it exists; it is filled in automatically with a Sarvam key, otherwise the admin types it, and workers see the closest available language. Street addresses are shown as typed.

- Without the `SARVAM_VA_*` settings the call happens in the browser. Phone calls through Sarvam Voice Agents are implemented but need a Voice Agents workspace, an agent and a telephony number to try. There is no WhatsApp or SMS integration yet; the "Sent on WhatsApp" row is a mock-up.
- `npm run sarvam:check` makes one Sarvam chat call to confirm the key in `.env` works.
- Demo mode depends on the browser. Chrome supports `hi-IN`, `mr-IN` and `en-IN` recognition but needs an internet connection. Firefox has no speech recognition, so it falls back to typing and buttons. Marathi text-to-speech voices are usually missing, so Marathi is read with the Hindi voice.
- The call recording on the scorecard is a synthesised replay of the transcript; audio is not stored.
- In Demo mode, free-text answers in Hindi or Marathi have no English translation (Live voice adds it).
- Distances are straight-line estimates × 1.3, not road routes. Only Pune areas are in the table.
- Interview slots are fixed per job (two options); there is no calendar integration.
- Only the Anthropic LLM adapter is implemented (`OPENAI_API_KEY` is reserved).
