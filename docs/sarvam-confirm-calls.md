# Confirm calls: Kaamyab calls the workers you picked

On a job's Applications page, the agency (or a shop owner) ticks the workers it wants and clicks
**Call to confirm**. Kaamyab calls each one from the registered hiring number and asks:

1. "You applied for the *role* job in *area*. Is that right?"
2. "Do you still want this job, and are you free to start work?"
3. If yes: "From which day can you start work?" If no: "Can we call you later about other jobs?"

The call opens the way every Kaamyab call does: Riya's name, the agency's name, "this call is
recorded", and "Kaamyab never asks you for money, not a single rupee". It is spoken in the worker's
language from their first call (Hindi, Marathi or English). "Talk to a person" works at any step.

## Who decides

The engine, `server/engine/confirm.js`, decides. It is pure code, and every outcome has a test in
`server/tests/confirm.test.js`.

| Outcome | When | What changes |
|---|---|---|
| `confirmed` | Applied: yes. Still free: yes. | The row shows "Confirmed: can start *day*". The worker is `available`, last check-in is now, and their join day is saved. |
| `not_available` | Applied: yes. Still free: no. | The row shows "Not available now". If they said not to call again, the worker becomes `not_looking` and their consent is withdrawn, so they leave every lead list. |
| `not_applied` | They say they never applied. | The row shows "Says they did not apply". Nothing else changes. |
| `human` | They ask for a person. | The application is flagged for a call back. |
| `unclear` | Two answers in a row that the engine cannot read, silence, or a line that dropped. | The row shows "No clear answer" with **Call again**. |
| `no_answer` | The phone never connected, or there was no result within 10 minutes. | The row shows "Did not pick up" with **Call again**. |

A "no" is never read as a yes. "I don't know" (pata nahi, माहीत नाही) when asked for a start day
is not a "no": the worker is confirmed, with the day left unknown. A worker already placed in a job is
never called. A worker with a confirm call still running is not called twice.

The result is written in one transaction to:

- the `confirm_calls` row (status, answers, transcript);
- `candidates.availability`;
- `workers`.

## Lead availability calls (Kaamyab leads)

On **Kaamyab leads**, an agency or a shop picks workers who called before and asks Kaamyab to call
them. Each one gets the same short call, with the same engine (`kind: 'lead'`), from the same number:

1. "You called Kaamyab about work before. Are you still looking for work?"
2. If yes: "*Agency* needs a *role* in *area*, *pay*. Do you want this job? If you say yes, we will
   give your number to *agency*."
3. If yes: "From which day can you start work?"

| Outcome | What changes |
|---|---|
| `confirmed` | The lead is accepted and the phone number unlocks. The worker is marked available, with the date checked. They appear in the job's Needs review tab. |
| `available` | Still looking, but not for this job. The worker stays available, with the date checked. |
| `not_available` | Not looking for work. The worker becomes `not_looking` (out of every lead list), with the date checked. They come back only when they call and ask for work. |
| no answer, unclear, a person | The lead is tried again (up to 3 tries), then shows "No answer". |

The Kaamyab leads cards show "Available · checked 2 days ago" (or "Not looking") from the last check.
Every question is asked at most twice; the second time in simpler words, then the call ends politely.
A real call goes only to numbers in `OUTBOUND_ALLOW`. Otherwise, the recruiter runs it on the
**Calls to past callers** page.

## Phone or browser

| Setup | What happens |
|---|---|
| Phone line set up, and the worker's number is in `OUTBOUND_ALLOW` | A real call goes out from `SARVAM_VA_AGENT_NUMBER`. |
| No keys, or the number is not allowed | The call waits on the page under "calls to run here". The recruiter runs it in the browser and answers for the worker; the same engine decides. |
| The phone call cannot be placed (Sarvam error) | The call falls back to the browser, and the error is noted on the call. |

For now there is **one registered number**: every agency's confirm calls go out from
`SARVAM_VA_AGENT_NUMBER`. The greeting still names the agency that posted the job.

## Sarvam setup

There is nothing new to build in Sarvam. Confirm calls use the same relay agent as the hiring line
(see `docs/sarvam-inbound.md`):

- **Outbound call:** `POST https://apps.sarvam.ai/api/outbounds/v1/orgs/{org}/workspaces/{ws}/outbounds`
  with `agent_variables = { call_id: "cf-…", language, first_message: "" }` and the call's own webhook URL.
- **`kaamyab_start` (on_start):** `POST /api/voice/sarvam/start` with `call_id`. A `cf-` id is
  handled by the confirm engine, which returns the greeting and the first question as `first_message`.
- **`kaamyab_turn` (run):** `POST /api/voice/sarvam/turn` with `call_id` and `said`. Returns `say`, `done`, `language` and `step`.
- **End of call:** `POST /api/webhooks/sarvam-confirm/:id?token=<HMAC>`. The token is the same HMAC
  as the other outbound calls (`SARVAM_VA_WEBHOOK_SECRET`, or else `SARVAM_VA_API_KEY`). If the agent
  has a stored webhook, `/api/webhooks/sarvam-inbound` also routes `cf-` calls here using the
  `call_id` in the agent's variables.

Settings: `SARVAM_VA_API_KEY`, `SARVAM_VA_ORG_ID`, `SARVAM_VA_WORKSPACE_ID`, `SARVAM_VA_APP_ID`,
`SARVAM_VA_APP_VERSION`, `SARVAM_VA_CONNECTION_ID`, `SARVAM_VA_AGENT_NUMBER`, `SARVAM_VA_TOOL_KEY`,
`PUBLIC_URL`, `OUTBOUND_ALLOW`. They are all already in `.env.example`. While testing, put only your
own phone in `OUTBOUND_ALLOW`, so seeded demo numbers never ring.

## API (admin)

| Route | What it does |
|---|---|
| `POST /api/admin/jobs/:id/confirm-calls` `{ candidateIds }` | Makes one call per ticked application and dials the ones that can go by phone. |
| `GET /api/admin/jobs/:id/confirm-calls` | Lists the job's calls, and whether the phone line is ready. |
| `POST /api/admin/confirm-calls/:id/start`, `/turn` | Run a call in the browser. |
| `POST /api/admin/confirm-calls/:id/retry` | Call again after "no answer" or "unclear". |

## Check it

1. Without keys: open a job's Applications page, tick two workers, click **Call 2 to confirm**, then
   **Run call with …**. Answer Yes, Yes, From tomorrow. The row shows "Confirmed: can start Tomorrow".
2. With keys: put your own number in `OUTBOUND_ALLOW`, apply to a job from that phone, tick yourself,
   and click **Call to confirm**. Your phone rings from the hiring number. When you hang up, the row
   updates within a few seconds.
