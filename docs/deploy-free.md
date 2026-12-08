# Host Kaamyab for free and test every flow

The hosting is free: Render's free web service runs the app, Neon's free Postgres keeps the data, and
GitHub holds the code. What costs money is Sarvam usage, paid from your Sarvam credits:

- your number (₹59 per 30 days, already bought);
- phone calls (about ₹3.50 a minute, plus telephony);
- the live voice and LLM used in browser calls.

Browser calls in Demo mode cost nothing.

| Piece | Free plan | Limit to know |
|---|---|---|
| Render web service | Free, no card | Sleeps after 15 min idle; the app pings itself to stay awake. 750 hours a month is enough for one service all month. |
| Neon Postgres | Free, no card | 0.5 GB, does not expire. |
| GitHub | Free private repo | |

## 1. Code on GitHub

Render deploys from a Git repo you own. Create a **private** repo, for example `kaamyab`, with no README.
Then push this branch to it as `main`:

```
git remote add mine https://github.com/<you>/kaamyab.git
git push mine feature/v3-lead-gen-pool:main
```

## 2. Postgres on Neon

1. Sign up at neon.tech and create a project. Pick the region **AWS Asia Pacific (Singapore)**, which is close to Render's Singapore region.
2. Copy the connection string. It looks like `postgresql://user:password@ep-....ap-southeast-1.aws.neon.tech/neondb?sslmode=require`.

## 3. The app on Render

1. Sign up at render.com with GitHub and allow access to the new repo.
2. Choose **New → Blueprint** and pick the repo. Render reads `render.yaml`.
3. Fill in the values it asks for. Leave a value empty if you don't have it yet.

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | The Neon connection string |
   | `SARVAM_API_KEY` | Your Sarvam API key |
   | `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Your admin login. Use a strong password: the link is public. |
   | `SARVAM_VA_AGENT_NUMBER` | Your Sarvam number, for example `+91 20 7123 4567` |
   | `SARVAM_VA_TOOL_KEY` | The same value as in your local `.env` (copy it from there) |
   | `OUTBOUND_ALLOW` | Your own phone numbers, comma-separated. Only these get real outbound calls. |
   | `SARVAM_VA_API_KEY`, `_ORG_ID`, `_WORKSPACE_ID`, `_APP_ID`, `_APP_VERSION`, `_CONNECTION_ID` | From the Sarvam console. Needed for recordings and outbound calls; can wait until step 4. |

4. Deploy. The first build takes a few minutes. Your address is `https://kaamyab-xxxx.onrender.com`. `PUBLIC_URL` sets itself from it.
5. Open `https://<your-app>/api/status`. Check two things:
   - `services.database.restored` is `true`;
   - `services.inbound.missing` is empty once the three line settings are in.

## 4. The agent on your Sarvam number

Follow [sarvam-inbound.md](sarvam-inbound.md), step 2. In short:

1. **Find the setup text.** Sign in at `https://<your-app>/admin`, then open `https://<your-app>/api/admin/phone-line`. It shows the agent prompt, both tool URLs and the webhook URL, with your address filled in.
2. **Create the agent.** In the Sarvam console:
   - allow Hindi, Marathi and English, with a female voice;
   - paste the prompt;
   - add the variables `call_id`, `first_message` and `language`;
   - set the first message to `{{first_message}}`.
3. **Add the tools.** Add `kaamyab_start` (on start) and `kaamyab_turn` (run). Use header auth with `X-Kaamyab-Key` set to your tool key. Set the max wait to 10 s.
4. **Add the webhook.** Use `https://<your-app>/api/webhooks/sarvam-inbound?key=<tool key>`.
5. **Deploy it on your number.** Add an inbound config for 00:00–23:59, all days, `Asia/Kolkata`.
6. **Copy the IDs.** Copy the org, workspace, app and connection IDs and the app version into Render. Render then redeploys, and the data stays because it lives in Postgres.

## 5. Test every flow

| # | Flow | Where | What to check |
|---|---|---|---|
| 1 | Health | `/api/status` | Database restored, inbound ready, outbound shows your listed numbers |
| 2 | Agency | `/admin` | Today. New job from a pasted listing, then publish. Get candidates shows **your real number**. |
| 3 | Worker app in the browser | `/` on your phone (Chrome) | Log in (the code shows on screen) → open a job → I want this job → answer → talk out loud → interview pass |
| 4 | Job link | `/j/quickstaff/<job no.>` on your phone | Listen, then Call me with **your** number. Your phone rings (number in `OUTBOUND_ALLOW`); any other number gets the in-browser call. |
| 5 | **Inbound call** | Dial your Sarvam number | Riya, agency name, recorded, never asks for money, language → work and area → pick a job by saying its number → questions → read-back → result |
| 6 | Scorecard | Admin → Candidates | The inbound call is there with channel *Inbound call*, transcript, fit and intent; the recording plays once Sarvam has processed it |
| 7 | Soft leads | Admin → Soft leads → request | Seeded workers are not rung (their numbers are not allowed); use **Play the call (demo)** |
| 8 | Placements | Admin → Placements | Mark a joiner, then do the day-7 check-in |
| 9 | Survives a redeploy | Render → Manual deploy | Everything from steps 2–8 is still there |

If a phone call has a long silence at the start, the app was probably asleep. Open `/api/status` once
and call again. The self-ping keeps it awake after that.
