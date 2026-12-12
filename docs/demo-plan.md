# Final demo: plan, script and open items

Working notes for the final demo. Source: the Harshit and Aditya call (12 Dec), plus what is now on
kaamyab.onrender.com (commit 38cd72b). Tick items off as they land.

## What we agreed on the call

- **Two flows only, about 7 minutes.** (1) Agency, the main one, which includes a live worker call.
  (2) Small shop owner, the shortest. No worker-app screens: for the worker, the product is the phone call.
- **Spend the time on the voice agent** (3 to 4 minutes end to end). Form filling is not the USP, so
  New job goes fast, ideally prefilled.
- **Language:** Hindi and English on stage (the audience is in Bengaluru). Marathi maybe once, to show it works.
- **Live calls:** the worker calls the hiring line from a normal iPhone ("a delivery worker"). For the
  shop flow, the outbound agent rings Harshit's own phone, so one seeded network worker carries his number
  (it must be in `OUTBOUND_ALLOW`).
- **Happy path only** on stage: pick one job, answer normally, one or two questions.
- **Pricing and plans are not walked through.** When asked how we make money, go to the backup slides.

## Open items

Aditya:
- [x] Today: four steps without links (33206ed). Check the wording reads: add a job, get a hiring line,
      Kaamyab interviews every caller, meet the shortlisted ones.
- [x] New job: "What the caller needs" renamed (now "Candidate requirements", 471ca76).
- [x] Shop: separate Call results page, one page per call (471ca76).
- [x] Kaamyab leads: skilled and unskilled in one list, Role dropdown (a91b2bf). Check that you can type in it.
- [x] One call button on leads (471ca76).
- [ ] Applications: no "call workers" option on someone already shortlisted; no "Call myself" button. Check.
- [ ] Leads table: clicking a row to see details should not untick it (an info button or similar).
- [ ] Shop demo account starts with enough contacts, so "Buy contacts" never appears on stage.

Harshit:
- [ ] Seed data: realistic names everywhere (no "Callback caller"), believable numbers on Today,
      one demo job with good role questions, and one network worker with Harshit's number.
- [ ] Call recordings: the player is grey and shows 0:00 on the live site. Fix or hide.
- [ ] Inbound (hiring line) and outbound (lead call) agents: test and tune on real calls.
      Sarvam v3 draft has the new instructions; commit it and point the number and `SARVAM_VA_APP_VERSION` at it.
- [ ] Check all Render env vars.
- [ ] "Paste a listing" on New job: test it, or hide it for the demo.
- [ ] A job posted on stage shows on the hiring line (and in the worker app).

Both:
- [ ] Deck, about 5 to 6 slides plus backups. Target: tomorrow evening.
  1. Problem (agencies and shops cannot find people fast for urgent or peak hiring, and lose clients).
  2. Existing solutions and competition (job boards: pay per post, then all the screening is manual).
  3. Our solution: voice first, because workers may have no smartphone, no app, may not read.
  4. Validation: what agency owners and workers told us.
  5. What we built: app flow (agency, shop, worker), and 2 architecture slides (LLM converses, engine decides).
  - Backups: pricing and packs, market size, cost per call, expected investor and tech questions.

## Demo script (draft)

Timing is a target, not a rule.

**0. Open (30 s), on the Today screen.**
"Small staffing agencies in Pune fill security, housekeeping and waiter jobs for their clients. When a
client needs people urgently, the agency spends days on calls, and the people who call after office hours
are never picked up. Kaamyab gives the agency one phone number that interviews every caller, in Hindi,
Marathi or English, any time."

**1. Today (30 s).**
"This is where a recruiter lands. Kaamyab works in four steps: add a job, share your hiring number,
Kaamyab interviews every caller, you meet the shortlisted ones. Last 7 days: N calls answered, M of them
after office hours that nobody at the desk would have picked up, K shortlisted, interviews coming up."

**2. New job (45 s).** Security guard, Wakad, pay, night shift. Requirements as Must or Preferred
(Aadhaar, distance, shift). One question of our own: "If a stranger tries to enter without a pass, what
will you do?" Show the estimated interview time. Publish.

**3. Live call to the hiring line (2 to 3 min).** From the iPhone. Riya greets, says the call is recorded
and that Kaamyab never asks for money. Pick Hindi, say the area, she reads the matching jobs, pick the
new one, answer the requirements and our question, ask one question about the job, hear the read-back, say yes.

**4. Applications and scorecard (45 s).** The caller is in Shortlisted. Fit and intent, with the reasons
behind each, computed by code, not by the model. Transcript in Hindi with English. Phone number, schedule
an interview or mark not fit.

**5. Shop owner and the network (1 to 1.5 min).**
"Every call adds a worker to the Kaamyab network, with their consent. A new cafe needs a cook this week."
Log in as a shop, pick Cook in the Role dropdown, see workers nearby with fit and when they were last
checked, tick three (one is Harshit), Call. Harshit's phone rings: "are you still looking? this job, this
pay, want it?" Say yes. Call results shows the yes and unlocks the number.

**6. Close (15 s).** "One phone number. Every caller interviewed. Every call grows the network."

## Screen-by-screen review

Notes from walking each screen on the live site, in demo order.

| Screen | What to fix | Who | Status |
|---|---|---|---|
| Today | 1. Demo agency is on the used-up free trial: "Your free trial is used up" in Needs you and "0 of 5 left" on the pack card. Put it on Growth with some left. 2. "Call back Caller": a caller with no name; show the number instead, and the reseed removes test calls. 3. 42 of 47 calls after office hours is not believable; aim for about 15 to 20. 4. Joined 0 next to "6 of 59 openings filled" reads oddly; seed 2 joined this week. 5. "Work callers asked for that you have no job for" is empty; seed 3 to 4 (driver, cook, electrician). It is the bridge to the network story. | Harshit (seed), code for 2 | Redesigned locally (hiring-line banner, 24-hour strip, new copy, clearer buttons); seed items still open |
| New job | | | |
| Jobs | | | |
| Applications / scorecard | | | |
| Shop login | | | |
| Shop: Kaamyab leads | | | |
| Shop: Call results | | | |

## Today screen redesign (local, not committed)

- A navy hiring-line banner at the top: the number in large type, a live "Answering now, 24×7" dot, one
  line on what it does, and Copy number. On the right: "N calls came while your office was closed" in
  orange, with a 24-hour strip of this week's calls (office hours shaded, after-hours bars in orange).
- How it works: "Post once. Kaamyab takes every call." Steps: Post a job, Share one number, Kaamyab
  interviews (marked "Kaamyab does this for you"), Meet the best.
- Number cards: Shortlisted, Interviews booked, Joined this week (calls moved into the banner).
- Needs you buttons say what they do: See the call, Check answers, Meet them, See the job.
  A caller with no name shows their number instead of "Caller".
- "Callers wanting work you don't have", and they are said to be saved in the network.
- The sidebar hiring-line card is hidden on Today only (the banner shows it).

## Needs you: the rules (in code, server/agency.js)

Needs you is the recruiter's to-do list: only things a person at the agency must do. It is not a list
of jobs or of every finished interview. In order:

1. **A caller asked to talk to a person.** "Call back Sunita Kamble". Gone once the recruiter records a decision.
2. **A call the engine could not decide** (an unclear answer). "Check Imran Shaikh's answers". Gone after a decision.
3. **Network workers who said yes to a job** on a Kaamyab call. "2 workers want job 214". Gone once decided.
4. **A job most callers fail**: fewer than 1 in 3 pass, naming the must-have they fail most.

Never here: shortlisted callers (they already booked a slot, so they are in Interviews), not-fit callers,
finished interviews, the plan or pack. A worker appears once (a network yes is not also listed under rule 2).

Steps card copy: "Two minutes from you. Every call from us." 1 You: Post a job. 2 You: Share your number.
3 Kaamyab, 24×7: Every caller interviewed. 4 You: Meet the shortlist.

## Script: Today (about 60 seconds)

Speak in English. Numbers in [brackets] come from the seed; read them off the screen.

**[Open on Today. Pause on the navy banner.]**
"This is QuickStaff, a security and housekeeping agency in Pune. This is the first screen their
recruiter sees every morning."

**[Point at the number and the green "Answering now, 24×7".]**
"This is their hiring line. One number for all their jobs, and it is answered every time, in Hindi,
Marathi or English, day or night."

**[Move to the orange number and the 24-hour strip.]**
"This week, [18] calls came while their office was closed. The orange bars are calls at night and in
the early morning. Nobody at the desk would have picked these up. Every one of them was interviewed."

**[Move to "Hire without making a single screening call". Point at each step as you say it.]**
"Kaamyab works in four steps. The agency posts a job: the role, the location and the requirements.
They share the hiring line where they already advertise: WhatsApp groups, posters, job boards.
Then Kaamyab takes over and interviews every caller, in the language they prefer.
And the recruiter only meets the shortlist."

**[Point at the Fit score and Intent score pills.]**
"Every candidate comes with two scores: fit, how well they match the job's requirements, and intent,
how much they actually want this job. Both are worked out by our engine from the answers, not guessed
by the AI."

**[Point at the three number cards.]**
"So far this week: [18] shortlisted, [7] interviews booked, [2] already joined."

**[Point at Needs you.]**
"The recruiter only steps in when a person is needed. Here, a caller asked to speak to someone, and two
workers from the Kaamyab network said yes to a job. Everything else, Kaamyab handled."

**[Click Post a job in the menu.]**
"Let's post a job."

Skip on stage: the Interviews list, the Open jobs table, the pack card and "Callers wanting work you
don't have" (come back to that one when telling the network story, if time allows).

## Post a job: changes (local)

- Subtitle: "Describe the job once. Kaamyab interviews every caller against it."
- Requirements legend: Must: a "no" rules the caller out. Preferred: asked and shown on the scorecard,
  but never rules anyone out. Off: not asked.
- "Role questions" is now "Screening questions": "Pick up to 3 questions for this role".
- Right panel is "What Kaamyab asks every caller" with an "About 3.5 min per call" pill. Fixed the
  "This job is the ... shift" placeholder (now "Night shift, 20:00 to 08:00. Is that okay?"). A question
  the agency wrote is tagged "Your question". Footer: callers can ask about the job at any point; Kaamyab
  answers only from this job's details and flags anything else.
- Paste a listing now reads waiter, cook, kitchen helper, bouncer, shop helper, gardener, plumber,
  electrician, barber, carpenter, and "3 people" as the headcount (tests in parse-listing.test.js).
  Safe to show on stage.

- Layout (v2): one compact form, four sections divided by lines: The job, Requirements (yes/no checks:
  Must / Nice to have / Off), Your questions (open questions answered in the caller's words; never rule
  anyone out; up to 3), Other details (folded). The "stranger without a pass" question is no longer
  offered (hidden in roles.json; old jobs still have it).
- Layout (v1, replaced): "Who can apply" (requirements) and "Screening questions" are their own cards, always open.
  Questions are tappable rows with a "1 of 3 picked" counter, a delete icon on your own questions, and a
  "+ Add your own question" row. "More details" keeps only hours, interview, languages and client.

## Script: Post a job (final, about 50 seconds)

The form opens already filled for the demo job (security guard, Wakad, 16,000 a month, night shift).
All four sections are open. Do not publish until the end.

**[Click Post a job in the menu.]**
"Posting a job takes under a minute. The recruiter describes it once, and Kaamyab interviews every
caller against it."

**[Point at The job: Role, Area, Pay, Shift.]**
"A security guard in Wakad, sixteen thousand a month, night shift, five people."

**[Point at Requirements, then at one Must and the Nice to have option.]**
"Requirements are yes-or-no checks on every call: lives nearby, can do nights, has an Aadhaar card,
age. A no to a Must means the caller is not a fit. Nice to have is only noted on the scorecard."

**[Point at Your questions. Type "Have you worked in a residential society before?" in the add row and
click Add.]**
"Then the recruiter's own questions. These are open questions, answered in the caller's own words, and
the recruiter reads the answers. I type it in English; Kaamyab asks it in Hindi or Marathi."

**[Point at the right panel, "What Kaamyab asks every caller", and the new question in it.]**
"And this is exactly what our voice agent will ask, in order, in about three and a half minutes. There
is our new question. If the caller asks something, Kaamyab answers only from this job's details."

**[Point at "What callers hear first", Hindi tab.]**
"Every call opens the same way: the call is recorded, and Kaamyab never asks for money."

**[Click Publish job.]**
"Publish, and the job is live on the hiring line. Now let's call it."

Optional, only if there is time: before step 2, click Paste a listing, paste a WhatsApp ad, click Fill
in the form: "Or paste the ad they already send on WhatsApp, and Kaamyab fills the form."

## Script: Jobs (about 30 seconds)

Layout (v3; cards kept, as agreed with Aditya):
- A white "Hire from Kaamyab's network" panel at the top: an orange-tinted people icon, one line on who
  is in the network, a green line "You get a worker's contact only when they confirm they are available
  now", and the orange "Find workers" button.
- Two tabs, Open and Closed. Short-term and one-event jobs sit in the Open list with a dated tag
  ("One event · 21 Dec · Starts in 9 days") instead of their own tab.
- Job cards have a compact navy header (job number, orange "N new calls" chip, role · area, address) and a
  thin navy outline; below on white:
  shift · pay in one line (openings show only in the Filled bar); a row of four numbers (calls, shortlisted, to review,
  interviews); the Filled bar; last call, a small Close job icon and "See applicants".
- Sorted by most new calls by default, so active jobs come first.
- New demo jobs: 218 Waiter, Cafe Kesar, Koregaon Park (permanent, 4 people); 220 Bouncer, Riverside
  Lawns, Mundhwa (one event, 15 people); 221 Banquet server, Shree Lawns, Wakad (short-term, 20 people).
  New role "Banquet server" with two questions; a second bouncer question. They have no calls yet.

**[Click Jobs in the menu.]**
"Every job the agency has posted, in one list: security guards, pickers, waiters for a new cafe,
bouncers for one big night. For each, how many called, who is shortlisted, interviews, and how many
places are filled."

**[Point at the orange "7 new" on Security guard, Wakad.]**
"Jobs with new calls come to the top."

**[Point at the network panel at the top.]**
"Short of people? Kaamyab's network has workers across Pune who called looking for work. Pick the
ones who fit, Kaamyab calls them, and you get a worker's contact only when they confirm they are
available now."

**[Click See applicants on Security guard, Wakad.]**
"Let's open the security guard job and see who called."
