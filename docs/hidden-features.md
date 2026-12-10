# Hidden features

These features are built and tested but hidden from the screens for now. To bring one back, set its switch to `true` in [`web/src/features.js`](../web/src/features.js), run `npm run build`, and restart the app.

When you hide a new feature, add a switch to `features.js` and a row here.

| Feature | Switch | Hidden on | What it does | Code |
|---|---|---|---|---|
| All callers | `allCallers` | 10 Dec 2026 | A menu item listing every call across jobs, including callers with no matching job. While hidden, `/admin/callers` still opens if typed in, and scorecards of callers with no job go back to Today. | `web/src/screens/agency/AllCallers.jsx`, `allCallers()` in `server/agency.js`, menu in `Shell.jsx` |
| Type Hindi or Marathi in English letters | `typeInHindiMarathi` | 10 Dec 2026 | On Post a job, a "Type in: English · हिंदी · मराठी" bar. With Hindi or Marathi picked, each word typed in English letters becomes Devanagari on space ("suraksha" → सुरक्षा) in Client, Interview at and Paste a listing. Needs the Sarvam key; without it the bar says so. Typing with a Hindi or Marathi keyboard works either way. | `web/src/screens/agency/TranslitField.jsx`, `POST /api/admin/transliterate` in `server/index.js`, `transliterate()` in `server/providers/sarvam.js` |

## Removed (not behind a switch)

These were taken out of the screens on request. The code that served them is still in place, so they are easy to add back.

| What | Removed on | Where it was | Still available |
|---|---|---|---|
| "New job" button at the top of Today | 10 Dec 2026 | `web/src/screens/agency/Today.jsx` | "Post a job" in the menu |
| "Apply link" button on job cards | 10 Dec 2026 | `web/src/screens/agency/AgJobs.jsx` | "Apply link" on the job's Applications page |
| "Your past callers" / "Callers of other agencies" tabs on Kaamyab leads | 10 Dec 2026 | `web/src/screens/agency/SoftLeads.jsx` | One list; each worker's panel still says where they came from |
