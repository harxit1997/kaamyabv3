# Final demo script (agency flow, about 7 minutes)

Matches the screens on kaamyab.onrender.com as of commit 7053fb5. Speak in English; the call is in
Hindi. Numbers in [brackets] come from the seed: read them off the screen.

Before going on stage:
- Hard refresh the admin once (Ctrl+Shift+R), log in, set the language switch to English.
- Phone in hand with the hiring number saved. Volume up, speaker on.
- Contacts: keep at least 3 for the network step, so "Buy contacts" does not appear.

---

## 1. Login (10 s)

**[Pause on the navy panel.]**
"Small staffing agencies in Pune fill security, housekeeping and waiter jobs for their clients. When a
client needs people urgently, the agency spends days on the phone, and anyone who calls after office
hours is never picked up. Kaamyab gives the agency one phone number that interviews every caller."

**[Log in.]** Lands on Today.

## 2. Today (60 s)

**[Point at the hiring line card: the number and "One number for all your jobs".]**
"This is QuickStaff's hiring line. One number for every job, answered every time, in Hindi, Marathi or
English, day or night."

**[Point at the orange number and the 24-hour strip.]**
"This week [18] calls came while the office was closed. Nobody at the desk would have picked them up.
Kaamyab answered every one."

**[Point at the four steps, one by one.]**
"Hiring without a single screening call. The agency posts a job and shares one number where it already
advertises. Kaamyab interviews every caller. The recruiter only meets the shortlist, and every candidate
comes with two scores: fit and intent."

**[Point at the three number cards, then Needs you.]**
"[32] shortlisted, [22] interviews booked, [2] already joined. The recruiter only steps in when a person
is needed: a caller who asked for a human, an unclear answer, a network worker who said yes."

**[Click Post a job.]**

## 3. Post a job (45 s)

The form opens as a complete demo job: Security guard, Wakad, Silver Oak Society, 16,000 a month,
night shift 8 pm to 8 am, 26 days with a weekly off, PF, 5 people.

**[Point at Role, Area, Pay, Shift.]**
"Four fields. The role fills in the rest: the usual hours, PF, and the requirements."

**[Open the requirements: Must, Preferred, Off.]**
"Each requirement is a must or a nice-to-have. A no on a must fails the caller; a no on a nice-to-have
only lowers the rank."

**[Type "Have you worked in a residential society before?" in the role questions and press Add.]**
"The agency can add its own question in English. Kaamyab asks it in Hindi or Marathi."

**[Click Publish.]** Lands on Share job.

## 4. Share job (20 s)

**[Point at "Answers 24x7" and the number.]**
"The job is live on the same number. Workers never need a job ID: Kaamyab asks where they live and what
work they want, and reads the matching jobs, newest first."

**[Point at the WhatsApp text in three languages.]**
"A ready message for WhatsApp groups, in Marathi, Hindi and English. It says no fee, because fake job
agents charging a registration fee is what these workers fear most. Let's call it."

## 5. The live call (about 3 minutes)

Call the hiring number from the phone, on speaker. One short answer per question. Say the area on its
own; if the area and the work come in one sentence, Riya asks for the work again.

| Riya asks (in Hindi) | Say |
|---|---|
| Greeting, call is recorded, Kaamyab never asks for money, which language | "Hindi" |
| Your name | "Mera naam Amit Yadav hai" |
| Where do you live | "Wakad" |
| What work do you want | "Security guard" |
| Up to 3 jobs, newest first | "Ek" |
| The job, night shift 8 pm to 8 am, okay? | "Haan, raat ki duty chalegi" |
| Aadhaar card? | "Haan, hai" |
| Your age? | "Battis saal" |
| Read-back: Wakad, night shift, Aadhaar, 32. Correct? | "Haan, sab theek hai" |
| Done security or gate duty before? | "Haan, do saal ek mall mein guard tha" |
| Worked in a residential society before? (the question we added) | "Haan, ek saal Hinjewadi ki society mein" |
| Expected monthly pay? | "Solah hazaar" |
| When can you join? | "Kal se" |
| Would you also do other work? | "Haan, housekeeping bhi kar lunga" |
| Any question? | "Hafte mein chhutti milegi?" Riya answers from the job record and moves on. |
| Read-back: pay, night shift, 26 days, weekly off, PF, no fee. Okay? | "Haan, theek hai" |
| Can we call you about other jobs? | "Haan" |
| Where did you get this number? | "WhatsApp group pe dekha" |
| Interview Monday 11 am or Tuesday 11 am? | "Monday wala" |
| Confirmed, bring Aadhaar | Hang up |

Narrate briefly between turns, only these four:
- "Must-haves are read back, so a mishearing is fixed on the call, not by a recruiter later."
- "That is the question we typed in English, asked in Hindi."
- "His question is answered only from the job record. If it is not there, Riya says she will ask the
  agency. She never promises anything the job does not say."
- "The pay, the shift and 'no fee' are read word for word, and his yes is saved with the time."

## 5b. A second call that does not fit (60 s, if time allows)

Call again from a second phone. Answer as before, except:

| Riya asks | Say |
|---|---|
| Night shift 8 pm to 8 am, okay? | "Nahi, raat mein nahi kar sakta, din ki duty chahiye" |
| Read-back: night shift does not work for you. Correct? | "Haan" |
| Another job near you, want to hear it? | "Haan", then pick one |

Narrate: "A no stays a no; the engine decides, not the AI. He is not a fit for this job, so on the
same call Riya offers the other open jobs near him. The agency did nothing."

## If a mentor asks or tries to break it

- **Try to break it:** let them call and say anything: "wrong number", "busy, call later", "are you a
  robot?", "I live in Mumbai", "give me 18,000", "khana milega?". Each ends politely or is answered from
  the job. They can also change an earlier answer ("mera naam Harshit hai", "main Hadapsar mein rehta hoon") or ask
  about a job in the list ("banquet wala batao"). 30 such callers are tested on every change (`npm run eval:calls`).
- **A caller who wants none of the jobs:** Callers, "Wanted other work" (also a card on Today): what they want,
  their experience, area and pay. A caller who picked a job opens under that job. Other agencies can find them in the Kaamyab network; this agency's own leads never show them.
- **Guardrails:** "Every line Riya speaks is checked against the job record before the caller hears it.
  Asked for 18,000, the AI once said 'haan, 18,000…'. The check caught it and the engine's own line was
  spoken instead. A question the job does not answer is always 'I will ask the agency'."
- **If the AI is slow or down:** that turn runs on the rules and templates; the caller does not notice.
  With no key at all, the whole call runs in the browser.
- **Tests:** 289 unit tests, one for every decision (must-haves, fit, intent, outcome, billing).
- **Where to share:** Share job shows, for each channel, how many callers and what share were
  shortlisted.

Full detail: `docs/voice-engine.md`.

## 6. Jobs and applications (20 s)

**[Click Jobs. The new job is first, with "1 new call".]**
"The job we posted three minutes ago, with the call that just came in."

**[See applicants. Point at the row.]**
"Amit is already shortlisted, with an interview booked. Nobody at the agency picked up the phone."

**[Click the row.]**

## 7. Scorecard (45 s)

**[Point at the header and the interview banner.]**
"Shortlisted, four of four must-haves, interview Monday 11 am, booked on the call."

**[Point at Fit and Intent.]**
"Fit: the must-haves he meets. Intent: six signals from his answers: wants this job, can start this
week, accepts the pay, asked a question, finished the call, open to other work. The AI only talks and
writes down answers. Our engine decides, with plain rules and a test for every decision, and both
scores are labelled as estimates."

**[Point at the must-haves rows, then Their answers.]**
"Why he fits, one line each, and his answers in his words with the English beside them."

**[Click See contact info, then press play on the recording for a few seconds.]**
"His number, the full recording and the transcript, for anyone who wants to check."

## 8. Where to share (15 s, optional)

**[Back to the job, Share job. Scroll to "Best places to share, by kind of work".]**
"Every caller is asked where they got the number. So the agency learns where each kind of worker looks:
guards on WhatsApp groups, warehouse pickers from posters at the gate."

## 9. Kaamyab leads: hire from the network (40 s)

**[Click "Pick workers near Wakad", or Jobs, then Find workers. Kaamyab leads opens; pick Security guard in Role.]**
"Now the paid part. Agencies told us they will pay when time is short: a new site where they have no
base, Diwali when guards go home, 20 bouncers for one event."

**[Point at the three steps.]**
"Every worker who called Kaamyab and agreed to hear about other jobs is in the network. The agency picks
workers by role and when they last checked in. Kaamyab calls each one, tells them about the job and checks they are still free.
Only a yes unlocks the name and number, and only a yes is charged."

**[Tick two workers, Call 2 selected workers.]** With no phone line, the call opens in the browser;
answer "haan" and a start day.

**[Open Called: see results.]**
"He said yes. The number is unlocked, and he joins the shortlist like any other caller."

## 10. Close (15 s)

"One number, answered day and night, in the worker's language. Every caller interviewed and scored.
Every call grows the network that fills the next urgent job."

---

Skip on stage: Plan, All callers, worker history, the shop flow (backup if asked about small
businesses), and pricing (go to the backup slides).
