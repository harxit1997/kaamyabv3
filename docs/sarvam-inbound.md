# The hiring line: real inbound calls on your Sarvam number

A worker dials the agency's number. Sarvam answers, and Kaamyab's interview engine runs the call turn
by turn. The engine picks the job, checks the must-haves, reads the terms back and decides the outcome,
exactly as it does for an in-app call. The result shows up on the agency dashboard like any other call.

## How it works

Sarvam Voice Agents runs the phone side: telephony, speech-to-text, the voice, and its own LLM. That LLM
can't be swapped for ours, so the agent is set up as a relay. It calls two Kaamyab API tools and speaks
back exactly what they return.

| When | Sarvam calls | Kaamyab returns |
|---|---|---|
| The call connects (`on_start`) | `POST /api/voice/sarvam/start` with the caller's number and the interaction id | `call_id`, `first_message` (greeting, trust line, language question), `language` |
| Each time the caller speaks (`run`) | `POST /api/voice/sarvam/turn` with `call_id` and the caller's words | `say` (the next line, word for word), `done`, `language`, `step` |
| The call ends (webhook) | `POST /api/webhooks/sarvam-inbound` | stores the duration and Sarvam's transcript; closes a cut-off call as a call back |

If the agent somehow never calls the turn tool, the webhook rebuilds the interview from the agent's
variables and runs it through the same engine. A spoken "no" is never turned into a yes.

The same agent also handles outbound calls from the hiring line (pool invites, "Call me", day-7
check-ins). Kaamyab creates the call first and passes `call_id` in the agent variables, so `on_start`
answers that call and doesn't create a new one.

## 1. Settings (`.env` or the Render dashboard)

| Variable | What it is |
|---|---|
| `SARVAM_VA_AGENT_NUMBER` | The number you bought on Sarvam, e.g. `+912048701122`. Calls to it are routed to the agency whose hiring number matches its last 10 digits (QuickStaff by default). |
| `SARVAM_VA_TOOL_KEY` | A long random secret you make up, for example with `openssl rand -hex 24`. Sarvam sends it on every tool call. |
| `PUBLIC_URL` | The https address of this app, e.g. `https://kaamyab.onrender.com`. On Render it is set automatically. |
| `OUTBOUND_ALLOW` | Numbers that may get a real outbound call (comma-separated, or `*` for any). Empty means none: those calls run in the browser. While testing, list only your own phones. |
| `SARVAM_VA_WEBHOOK_SIGNING_SECRET` | Optional. The signing secret of a stored webhook config, if you use one. |
| `SARVAM_VA_API_KEY`, `SARVAM_VA_ORG_ID`, `SARVAM_VA_WORKSPACE_ID`, `SARVAM_VA_APP_ID` | Needed for call recordings on the scorecard and for outbound calls. |
| `SARVAM_VA_CONNECTION_ID`, `SARVAM_VA_APP_VERSION` | Needed for outbound calls. |

Set the agency's hiring number on the agency to the same number, so callers are matched to it.

Once the app is running, sign in at `/admin` and open `GET /api/admin/phone-line`. It shows what is
still missing and the exact prompt, tool URLs and webhook URL to paste into Sarvam, with your
`PUBLIC_URL` filled in. It never shows the key.

## 2. The agent in Sarvam's platform

The console is at indus.sarvam.ai → Voice Agents → Agents → Create from scratch.

1. **Settings.** Languages allowed: Hindi, Marathi and English only. Starting language: **Hindi** (every
   call starts in Hindi; the caller can switch to Marathi or English at any point). Allow the caller to
   interrupt the agent, including while the welcome message ({{first_message}}) is spoken, if the
   console offers it: the greeting is now one short line (Riya, the agency, the language question), and
   the recording and no-money line comes right after the language. A female voice (the agent is called Riya), speed 1.0,
   model temperature at the lowest ("Compliant").
2. **Instructions.** Paste the prompt from `/api/admin/phone-line` (it's also `AGENT_PROMPT` in `server/voice-line.js`).
   It tells the model that the greeting is already spoken (an older prompt said "your first sentence
   is the greeting", and the model said the greeting twice), to call the tool once per thing the
   caller says, to speak each line once, and to end the call as soon as `done` is true.
   Name the built-in tools in it: *Change Output Language* when the tool's language changes, *End
   Interaction* when `done` is true.
3. **Variables.** Add the input variables `call_id` (no default), `first_message` (a short fallback
   greeting) and `language` (default Hindi). Output variables are only a fallback.
4. **Greeting.** Set it to `{{first_message}}`, and open **Translations** and set every language
   (male and female) to `{{first_message}}` too. Otherwise the console speaks its own stale translation.
5. **Tool `kaamyab_start`.** API Tool, *When the call starts*, `POST {PUBLIC_URL}/api/voice/sarvam/start`.
   - Auth: Api Key, header `X-Kaamyab-Key`, value a secret holding your `SARVAM_VA_TOOL_KEY`.
   - Body: `call_id` = agent variable `call_id`. (The on-start tool cannot send the caller's number;
     the end-of-call webhook brings it, and the server saves it then.)
   - Advanced → Save reply into variables: `call_id`, `first_message` and `language` into the variables of the same name.
6. **Tool `kaamyab_turn`.** API Tool, *During the conversation*, `POST {PUBLIC_URL}/api/voice/sarvam/turn`, same auth.
   - Body: `call_id` = agent variable `call_id`; `said` = *Let the agent decide*, described as the caller's exact words.
   - Click **Send** once (with a real `call_id` in Test inputs) so the response fields appear, then set
     "Send fields from the API response to the agent" to: Say exactly this, word for word, without
     changing or translating it: `@say` End the call after saying it if this is true: `@done` Language: `@language`.
     Left empty, the agent only hears "Request completed successfully".
   - Max wait: 15 s. Turns usually take under 3 s with the LLM on, and well under a second with rules only.
   - Test it in **Test agent → Chat** before deploying, then **Commit** a version.
7. **Webhook.** `{PUBLIC_URL}/api/webhooks/sarvam-inbound?key={SARVAM_VA_TOOL_KEY}`. If you use a stored
   webhook config instead, put its signing secret in `SARVAM_VA_WEBHOOK_SIGNING_SECRET`; the
   `Sarvam-Signature` header is then checked and `?key=` isn't needed.
8. **Deployment and inbound hours.** Deploy the app version on your number with an inbound config. The
   default window is 09:00–18:00. For a 24×7 line, set `start_time` 00:00, `end_time` 23:59, all seven
   days, timezone `Asia/Kolkata`.

## What the caller hears

1. A short greeting in Hindi (Riya, the agency, "Hindi, Marathi or English?" by name, no numbers),
   then, right after the language, the recorded-call line and "Kaamyab never asks for money". Asking for another language ("Punjabi?") gets "Sorry, I only speak
   Hindi, Marathi and English"; "Marathi mein bolo" at any step switches the call and repeats the question.
2. Name and area, then "what work do you want?". Up to 3 matching open jobs are read out (role,
   area, pay, shift), with no numbers. The caller picks one by its work or area ("वाकड वाली"), "the
   first one", or says "none" ("कोई नहीं"). An area far from every open job hears "Sorry, no job near
   you right now, we will call you when one comes up", then the general profile.
   At any step the caller can interrupt: a question about the jobs (which jobs, pay, timing, food, how
   many) is answered from the job records; something Riya cannot do (another language, WhatsApp) gets
   "Sorry, I cannot do this". Then "Shall we continue with the interview?": yes goes on from the
   question that was left, no ends the call with "You can call this number any time for jobs".
   If Sarvam sends a sentence twice within 4 seconds, or first a piece and then the whole within 8
   seconds, it counts as one turn. Raising the agent's end-of-speech wait (if the console offers it)
   cuts the pieces further.
3. A job picked: that job's interview (must-haves, role questions, pay, start date, read-back, terms).
4. None of the jobs, work we have no job for ("driver"), or no open job at all: the general profile.
   "What work do you want?" (skipped if already said), where they worked before and for how long,
   Aadhaar, age, expected pay, start date. Then "Can we call you about other jobs?". The answers go to
   the worker's profile, which feeds Kaamyab leads.

Every question is asked at most twice (the second time in simpler words, or as a yes/no question),
then the call moves on. The same words sent twice by a tool retry count once.

## 3. Check it

1. Run `curl -H "X-Kaamyab-Key: $KEY" -H "Content-Type: application/json" -d '{"caller":"9000000000"}' $PUBLIC_URL/api/voice/sarvam/start`.
   It should return a `call_id` and the greeting.
2. Call the number from your phone. You should hear Riya, then the agency name, then "this call is
   recorded", then "Kaamyab never asks for money", then the language question.
3. In `/admin`, the call shows up under the job with channel *Inbound call*, and the recording plays on the
   scorecard once Sarvam has processed it.

## Limits to know

- Sarvam has no DTMF (key presses). Callers say "one", "two" or "three" (ek, don, teen) for the
  language and for job picks, and the engine understands the digits as words.
- A tool call has at most 30 s. If Kaamyab doesn't answer, the agent says the network is slow and
  tries again with the same words.
- Pay-as-you-go allows 4 calls at a time. The number costs ₹59 per 30 days, plus ₹3.50 a minute.
- The phone line doesn't use the per-IP limits in `server/limits.js`. If `SARVAM_API_KEY` is set, the
  turn tool uses the LLM conversation mode; otherwise it uses rules.
