# Real phone interviews with Sarvam Voice Agents

Kaamyab runs the same screening interview in two ways:

| | In-app call (works today with `SARVAM_API_KEY`) | Real phone call (needs the settings below) |
|---|---|---|
| Where | The worker's browser | The worker's own phone rings |
| Ears | Saaras v4 realtime STT over WebSocket, Sarvam VAD end-of-speech | Sarvam Voice Agents telephony |
| Voice | Bulbul streaming TTS; the worker can interrupt | Sarvam Voice Agents |
| Brain | Kaamyab's interview engine + `sarvam-105b-conversations` for replies the rules can't parse and for the worker's questions | The Sarvam agent you build from the prompt below |
| Decision | Kaamyab's must-have rules | The same rules: the agent's answers are replayed through the engine |

When the phone path is set up, the ringing screen shows **"Call my phone instead"**. Kaamyab asks
Sarvam to ring the worker's number, and Sarvam posts the transcript and the captured answers to the
Kaamyab webhook when the call ends. Kaamyab replays those answers through the interview engine,
so the scorecard, read-back rules and fit / not fit decision are exactly the same as the in-app call.

## 1. Create the agent in Sarvam

In the Sarvam Voice Agents platform (or through the `sarvam-voice-agents` MCP server in Claude Code),
create an agent with:

- **Languages:** Hindi, Marathi, English. Use the `language` variable to pick the language for the call.
- **Telephony:** a connection (Exotel, Twilio, Plivo or a Sarvam number). Note its connection id and the agent's phone number.
- **Input variables** (Kaamyab fills these when it places the call):
  `candidate_name, language, agency, job_role, job_area, job_address, shift, shift_type, pay, pf, work_days, perks, interview_slots, role_question_1, role_question_2, role_question_3, checks`
- **Output variables** (the agent fills these during the call; Kaamyab reads them from the webhook):

| Variable | Format |
|---|---|
| `consent` | `yes` / `no` |
| `candidate_area` | Pune area name in English, e.g. `Hadapsar` |
| `shift_ok` | `yes` / `no` |
| `has_aadhaar` | `yes` / `no` |
| `age` | digits, e.g. `24` |
| `readback_ok` | `yes` / `no`: the worker confirmed the four answers read back |
| `role_answer_1`, `role_answer_2`, `role_answer_3` | the worker's answer, in English |
| `expected_pay` | rupees per month, digits, e.g. `16000` |
| `join_date` | `today`, `tomorrow`, `next week` or a weekday |
| `candidate_questions` | what they asked, in English, or `no` |
| `interview_slot` | the weekday of the slot they picked, e.g. `wednesday` |
| `wants_human` | `yes` if they asked for a person |

### Agent prompt

```
You are Riya, a phone interviewer calling from Kaamyab for {{agency}} about a {{job_role}} job in {{job_area}}, Pune.
Speak only {{language}}, in short simple sentences. One question at a time. Never judge accent, grammar or fluency.
Never promise anything that is not in these instructions. If they ask something you cannot answer, say you will ask
{{agency}} and let them know.

Start: greet {{candidate_name}}: "I am Riya, calling from Kaamyab for {{agency}}." Say the call is recorded, that
Kaamyab never asks for any money, not a single rupee, and that they can say "talk to a person" at any time. Ask if
they can talk now. If no, thank them and end. Save consent.

Ask, one by one, and save each answer in the matching variable:
1. Where in Pune do you live? (candidate_area: the area name in English)
2. This job is {{shift}}. Is that OK? (shift_ok)
3. Do you have an Aadhaar card? (has_aadhaar)
4. How old are you? (age)
Read these four answers back in one sentence and ask if they are correct (readback_ok). If they correct one, ask only
that one again.
5. {{role_question_1}} (role_answer_1, in English)
6. {{role_question_2}} (role_answer_2, in English)
   {{role_question_3}} (role_answer_3, in English; skip it when the variable is empty)
7. What monthly pay do you expect? (expected_pay, digits)
8. When can you start? (join_date)
9. Do you have any questions? Answer only from these facts: pay {{pay}}, {{work_days}}, perks {{perks}},
   address {{job_address}}. Otherwise say the recruiter will tell them at the interview. (candidate_questions)
10. Offer the interview slots {{interview_slots}} one at a time until one works. (interview_slot: its weekday)
Thank them and end the call.

Rules: never turn a "no" into a "yes". If they ask for a person, set wants_human to yes, say a person will call them back,
and end. If an answer is unclear, ask once more in simpler words, then move on.
```

## 2. Configure Kaamyab

Add to `.env` (all required except the secret and the version):

```
SARVAM_VA_API_KEY=        # Voice Agents workspace API key (X-API-Key), not the Model API key
SARVAM_VA_ORG_ID=
SARVAM_VA_WORKSPACE_ID=
SARVAM_VA_APP_ID=         # the agent's app id
SARVAM_VA_APP_VERSION=1
SARVAM_VA_CONNECTION_ID=  # telephony connection id
SARVAM_VA_AGENT_NUMBER=   # the agent's phone number, e.g. +918047XXXXXX
PUBLIC_URL=               # where Sarvam can reach this server, e.g. https://kaamyab.example.com
SARVAM_VA_WEBHOOK_SECRET= # optional; signs the per-call webhook URL (defaults to the API key)
```

Sarvam must be able to reach `PUBLIC_URL`. For a local demo, run a tunnel (for example
`cloudflared tunnel --url http://localhost:3000`) and use its https URL.

`GET /api/status` shows `"phone": true` when everything is set, and lists anything missing under
`services.phone.missing`.

## How it fits together

```
worker taps "Call my phone instead"
  -> POST /api/sessions/:id/phone
  -> Sarvam POST .../outbounds { app_config (agent, variables), user_config (+91 number), webhook_config }
  -> the worker's phone rings; the Sarvam agent runs the interview
  -> Sarvam POST /api/webhooks/sarvam-voice/:id?token=<HMAC of the id>
       { status, duration, final_agent_variables, interaction_transcript }
  -> Kaamyab replays the answers through server/engine/interview.js, stores the transcript,
     builds the scorecard; the recruiter sees it on the job dashboard
```

A missed, busy or failed call becomes **Call back** on the dashboard. A webhook that arrives after
the worker already took the in-app call only records the attempt.
