# Kaamyab: notes for Claude Code

Voice-first AI interviewer for blue-collar hiring. Candidate applies with name + number, gets a
simulated call, does a spoken screening interview, gets an Interview pass or a rematch. Recruiter
sees a scorecard. Hackathon prototype (Scaler × Wispr Flow, Build for Bharat).

## Decisions that override the original brief
- Languages: **Hindi (hi), Marathi (mr), English (en) only.** No Kannada, no Tamil, no "coming soon" chips.
- City: **Pune** (agency QuickStaff · Pune, recruiter Priya S). Area table in `server/engine/areas.js`.
- Database: built-in `node:sqlite` instead of better-sqlite3 (no native build). Needs Node ≥ 22.13; Docker uses node:24-alpine.

- Two logins. **Worker app** at `/` (choose language → mobile number + 4-digit code → name the first time; browse jobs, opt in, take the call, My jobs). **Admin** at `/admin` (email + password from `ADMIN_EMAIL` / `ADMIN_PASSWORD`, demo defaults when unset). Server guards: `/api/w/*` worker, `/api/admin/*` admin, `/api/sessions/:id/*` that call's worker or admin. Auth lives in `server/auth.js`, the UI guards in `web/src/auth.jsx`.
- The worker UI must stay usable for people who can't read well: big touch targets, icons on every fact, Listen buttons, and every string in hi/mr/en (`web/src/i18n.js`).

## Hard requirements
- `docker compose up` → app on port 3000. Must start with NO `.env` and NO keys (Demo mode).
- `.env.example` lists every variable; `.env` is git-ignored. Never log or commit keys.
- Voice-first; text and buttons are fallbacks only.

## Layout
- `server/engine/interview.js` is the core state machine: pure functions `createState`, `start`, `respond`.
- `server/engine/extract.js` holds the rule-based extractors. Safety rule: a "no" must never become "yes".
- `server/prompts.json` (bot lines) and `server/roles.json` (role questions) hold all three languages.
- `server/seed-data.js` holds scripted candidates that `seed.js` plays through the real engine. If you change prompts or extraction, delete `data/` and check the seeded outcomes (9 fit, 2 rematched, 2 review, 2 callback, 1 not fit).
- `web/src/voice.js` is the Demo (Web Speech) and record-mode (MediaRecorder + `/api/stt`, `/api/tts`) voice layer.
- `web/src/realtime.js` + `server/realtime.js` are the Sarvam realtime agent: mic PCM over WS `/api/sessions/:id/live` to Saaras realtime STT, Bulbul via `/api/tts/stream`, barge-in. Same interface as `createVoice`.
- `server/providers/sarvam-agent.js` (sarvam-105b-conversations via the `sarvamai` SDK) runs only when the engine sets `missed`; its canonical answer is replayed through `respond()`. The agent never decides outcomes, and its "yes" is dropped when the rules heard a no-word.
- `CONVERSATION_MODE=llm` (default with a key): "LLM converses, engine decides". `server/engine/conversation.js` (pure: turn context, TurnResult schema, slot + reply validation, what gets spoken) + `server/providers/sarvam-converse.js` (one chat call per turn) + `server/prompts/interviewer_system.md`. Validated slots reach `respond()` as `input.turn`; slots for later steps wait in `state.pending`. The model must never override a rule-heard "no" or decide an outcome; failures fall back to rules silently. The agent above is used only in `rules` mode. Tests: `server/tests/conversation.test.js`; live eval: `npm run eval:conversation`.
- `server/limits.js`: usage limits for a public link, checked once when a call is answered (`CALLS_PER_IP_PER_DAY` default 20, `DAILY_SESSION_CAP` default 200, and Demo mode for 30 min after any Sarvam HTTP 402). A limited call is marked `state.demo` and runs fully in Demo mode (browser speech, rules, no Sarvam calls). Tests: `server/tests/limits.test.js`.
- `server/phone.js` + `providers/sarvam-phone.js`: Sarvam Voice Agents outbound calls; the webhook's variables are replayed through the engine. Off unless all `SARVAM_VA_*` + `PUBLIC_URL` are set. See `docs/sarvam-voice-agent.md`.
- `web/src/i18n.js` holds the candidate UI strings. Recruiter screens are English.

## Design
Purple and white. Tokens are on `:root` in `web/src/styles.css`. Inter + Noto Sans Devanagari. Cards have a 20–26px radius and pill buttons, with dark call screens (#140B26 / #241640). No emoji. Respect reduced motion.

## Working style
Run `npm test` after engine changes. Run `npm run build` and then `npm start` to check the UI at http://localhost:3000.
