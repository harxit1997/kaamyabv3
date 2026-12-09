# Recruiter walkthrough: gaps and fixes

December 2026. I walked through every agency screen as a first-time recruiter would: someone who runs a small staffing office, hires on the phone all day, and has never seen Kaamyab. They have a laptop and limited patience, and they read English as a second language. For each screen I asked three questions: what is this page for, what do I do here, and what happens when I click.

Status: **Fixed** means the gap is fixed in this round. **Open** means it is still to do, with the reason.

## The journey a recruiter has to understand

1. Add a job (what, where, pay, who can do it).
2. Give workers the hiring number (WhatsApp, posters, job portals).
3. Kaamyab answers every call and interviews the caller.
4. Open the job's applications: shortlisted callers already picked an interview time.
5. Confirm the interview, meet the worker, mark them joined.
6. Not enough callers? Ask Kaamyab to call workers who called before (Kaamyab leads).

No screen said this. A recruiter landing on Today saw numbers and a to-do list with no idea where they came from.

## Gaps by screen

### Everywhere

| Gap | Status |
|---|---|
| No first-run explanation of how Kaamyab works or what to do first. | Fixed: a "How Kaamyab works" card on Today, with the four steps as links. It can be closed. |
| The hiring line card said "Demo: calls run in the browser". That is developer language, and there is no way to try a call. | Fixed: it now says "Not on a phone line yet", with a "Try a call" link to a job link page. |
| The same thing had different names: "Get candidates", "Share job" and "Get more"; "More candidates", "Request more leads" and "Find more on Kaamyab"; "Last active". | Fixed: Share job, Find more on Kaamyab and Last checked in are now used everywhere. |
| "Fit" and "Intent" were never explained in words a recruiter uses. | Fixed: each tab and table explains them in one line ("Fit: how many of your must-haves they meet. Intent: how keen they sounded."). |

### Today

| Gap | Status |
|---|---|
| "up from 0 last week" shows on a new account. It reads like a bug. | Fixed: the comparison only shows when last week had calls. |
| The open-jobs table had a "Get more" button that opened the share page. The name did not say that. | Fixed: renamed Share. |
| Needs you said "1 worker said yes to job 214 · Called from your past callers or the network". | Fixed: it now says "1 worker said yes to job 214 when Kaamyab called them". |

### Jobs and a job's applications

| Gap | Status |
|---|---|
| Times in the applications list showed only the hour ("4:26 am"), with no day. | Fixed: they show how long ago ("16 h ago"). |
| The main action, "Book interview · Tuesday", sat below a three-minute transcript. It also sounded like the recruiter still had to pick a time, but the worker already picked it on the call. | Fixed: the interview time and the action buttons now sit at the top of the scorecard. The button reads "Confirm interview". |
| Tab names (Call back, Needs review) gave no reason. | Fixed: a one-line description under the tabs says what each tab holds and what to do. |
| The share page said "See 36 shortlisted" and "219 calls" while the job had 5 shortlisted. The source table mixes demo history into real counts. | Fixed: the button and the source table count only real calls, so they match the job's applications. |

### Kaamyab leads

| Gap | Status |
|---|---|
| The job picker sat in the page header, far from the table it controls. | Fixed: it sits just above the table, with the list tabs. |
| The page opened on the newest job even when that job had nobody to show (0 and 0). | Fixed: it opens on the open job with the most workers to call, and each job in the picker shows its count. |
| "Last active" did not say active where. | Fixed: renamed "Last checked in": the last time the worker spoke to Kaamyab and said they want work. |
| A loose line, "8 workers hidden because they are in a job", and a paragraph of fine print. | Fixed: replaced by one "How this works" note in three steps, with the hidden-workers rule as one bullet. |
| "count as 1 / count as 2" on the tabs. | Fixed: the tabs are "Your past callers" and "Callers of other agencies". The cost sits in the side panel ("Uses 2 candidates from your pack if shortlisted"). |
| Skilled trades listed only the trade and skills, and the details sat in a side panel. An employer decides on level, specialities, own tools, last workplace, full-time or per day, pay, travel and when they can start. | Fixed: each worker is a card with all of that on the main screen. What unlocks on a yes (full name, phone number, call recording) is spelled out on every card. |

### All callers

| Gap | Status |
|---|---|
| Old calls showed the source "App", which no longer exists. | Fixed: they show "Job link". |
| No filter by status. A recruiter who wants "everyone who needs a call back" has to scan the whole list. | Fixed: status filter chips. |

### Plan

| Gap | Status |
|---|---|
| A free trial showed "Past your pack this period: 12 extra candidates, ₹1,350 on top". A trial has no overage, so this reads like a surprise bill. | Fixed: a used-up trial now says "Your free trial is used up. Pick a pack to keep getting candidates." |

### New job

| Gap | Status |
|---|---|
| The greeting preview said the call takes "about 5 minutes", while the panel next to it says about 3 and a half. | Fixed: the greeting says about 3 minutes. |
| Two day-and-time pickers labelled only "Interview slots": it was not clear they are the two times the call offers. | Fixed: the label is "Interview times offered on the call", and the two pickers are marked "First" and "Or". |

## Still open

- **Demo data on the live site.** The live database was seeded before the trade workers and the wedding job existed. `topUpDemo` in `server/seed.js` now adds missing demo records on each start (demo database only; it never changes an existing record). The demo trade workers drop off the list 30 days after they are added, like any worker who has not checked in.

- **Shop owners** (a cafe that needs a waiter tomorrow) use the agency screens. They need a two-step version: what work, which day. Not built; the flow and pricing are not decided.
- **Pricing change** (hiring line free for 20 calls a month, ₹1,999 new-site push, ₹199 per worker who says yes) is proposed, not built.
- **Skilled-trade details from real calls.** The demo trade workers have level, tools and last workplace set in the seed. A real call fills only what the role questions ask. The barber, cook and carpenter questions should ask about level, tools and last workplace directly.
- **No mobile layout for the agency screens.** Many owners work from their phone. The screens are built for a laptop.
- **No Hindi or Marathi for the agency screens.** They are English only.
