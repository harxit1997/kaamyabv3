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

1. **Language and voice.** Allow Hindi, Marathi and English. Pick a female voice (the agent is called Riya).
2. **Prompt.** Paste the prompt from `/api/admin/phone-line` (it's also `AGENT_PROMPT` in `server/voice-line.js`).
3. **Variables.** Add the input variables `call_id`, `first_message` and `language`. Add the output variables
   from the setup JSON too; they are used only as the fallback.
4. **First message.** Set it to `{{first_message}}`.
5. **Tool `kaamyab_start`.** Lifecycle *on start*, `POST {PUBLIC_URL}/api/voice/sarvam/start`.
   - Auth: API key, header `X-Kaamyab-Key`, value your `SARVAM_VA_TOOL_KEY`.
   - Body: `caller` = call context **User Identifier**, `interaction_id` = **Interaction ID**, `call_id` = `{{call_id}}`.
   - Save the response fields `call_id`, `first_message` and `language` into the variables of the same name.
   - Max wait: 10 s.
6. **Tool `kaamyab_turn`.** Lifecycle *run*, `POST {PUBLIC_URL}/api/voice/sarvam/turn`, with the same auth.
   - Body: `call_id` = `{{call_id}}`, `said` = the caller's exact words.
   - Tell the agent to say `say` word for word, and to end the call when `done` is true.
   - Max wait: 10 s. Turns usually take under 3 s with the LLM on, and well under a second with rules only.
7. **Webhook.** `{PUBLIC_URL}/api/webhooks/sarvam-inbound?key={SARVAM_VA_TOOL_KEY}`. If you use a stored
   webhook config instead, put its signing secret in `SARVAM_VA_WEBHOOK_SIGNING_SECRET`; the
   `Sarvam-Signature` header is then checked and `?key=` isn't needed.
8. **Deployment and inbound hours.** Deploy the app version on your number with an inbound config. The
   default window is 09:00–18:00. For a 24×7 line, set `start_time` 00:00, `end_time` 23:59, all seven
   days, timezone `Asia/Kolkata`.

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
