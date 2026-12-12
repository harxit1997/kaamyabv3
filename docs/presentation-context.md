# Kaamyab: context for building the hackathon presentation

Paste this whole file into a new chat as the brief. It is self-contained: what the product is, how it is judged, what is already built, the deck that exists, and what the deck still needs.

## 1. The product in one paragraph

Kaamyab gives a small staffing agency one phone number that interviews every caller by voice, in Marathi, Hindi or English, any time of day or night. The agency posts a job (role, area, pay, shift) and shares the number where it already advertises: WhatsApp groups, posters, at the gate. Every worker who calls is interviewed by a voice agent ("Riya"), checked against the job's must-haves and scored for fit and intent. The agency only meets the shortlist. Every caller who agrees joins the Kaamyab network, which agencies pay to use when they need people urgently.

- **Who pays:** small staffing agencies in Pune filling guard, housekeeping, warehouse, waiter and event jobs for their own clients. Local shops and cafes with an urgent gap use a lighter version.
- **Who calls:** blue-collar workers, often on a keypad phone, often without English, sometimes without reading. The whole journey is one phone call: no app, no form, no WhatsApp.
- **What we are not:** not a job board, and not a per-placement recruiter for big brands (that is Vahan). Workers never pay.
- **Live app:** kaamyab.onrender.com (agency login at /admin).

## 2. How we are judged

**Round 1, by mentors (100 points), everybody:**

| Criterion | Weight | What it means |
|---|---|---|
| Build depth | 50% | The logic, data and fallbacks built beyond the APIs |
| Live reliability | 20% | Mentors use it themselves, off script, and it holds up |
| Voice-first flow | 15% | How much of the core task runs on voice |
| User fit for voice | 15% | A clear user, a real pain point, and why voice wins |

**Round 2, by the jury (100 points), top 15:**

| Criterion | Weight | What it means |
|---|---|---|
| Problem and market opportunity | 25% | Who it is for, and how big the opportunity is |
| Competitive edge and adoption potential | 25% | Competition, why voice wins, and the moat |
| Technical depth and relevance | 25% | Does the product deliver on the problem it solves |
| Risks and challenges | 25% | What could go wrong, and how we would handle it |

Round 1 is mostly the live demo (section 6). Round 2 is mostly the deck. The current deck has no risks slide, and risks are a quarter of Round 2.

## 3. What is built (the facts the deck can claim)

**The call (voice-first, the whole product runs on one call):**
1. Greeting: Riya, the agency's name, "this call is recorded", and "Kaamyab never asks for money, not a single rupee" (fake job agents charging a fee is what these workers fear most).
2. Language by voice: Marathi, Hindi or English, fixed for the call.
3. No job ID: Riya asks where they live and what work they want, then reads up to 3 matching open jobs (role, area, pay) and the caller picks by voice.
4. Must-haves for that job: distance from their area, shift, Aadhaar, age (reading or police verification only if the job turns them on). Each is Must, Preferred or Off.
5. The agency's own questions, typed in English on the dashboard, asked in Hindi or Marathi.
6. Expected pay, start date, "would you also do other work?".
7. The worker's own questions, answered only from the job record; anything else is "I will ask the agency" and flagged.
8. Read-back of the must-haves; then pay, shift, days and "no fee" read from the job record, and the yes saved with a timestamp.
9. Consent: "Can we call you about other jobs? We stop once you get a job."
10. Outcome: a fit books an interview slot on the call; a caller who fails a must-have is offered the agency's other open jobs that fit, on the same call; unclear goes to review. "Talk to a person" works at any step.

About 3 minutes, one short question per turn (the agency owner said no worker sits through a 10 to 15 minute call).

**The engine: the AI converses, plain code decides.**
- The language model (Sarvam's sarvam-105b) only understands what the caller said and fills a fixed shape (area = Wakad, Aadhaar = yes), quoting the caller's own words as evidence; code checks the quote is really there. A spoken "no" can never become a "yes".
- Code decides everything that matters: each must-have pass or fail, Fit % (must-haves met out of the total), Intent % (six signals: wants this job, can start within 7 days, accepts the pay, asked a question, finished the call, open to other work; each signal is stored so the dashboard shows why), the outcome, and who reaches the network. Both scores are labelled as estimates.
- Every decision has a unit test: 270 tests, all passing, run without a network.
- Guardrails checked in code on every line the model writes: it cannot promise a job, reject anyone, judge accent or grammar, ask about religion, caste or family, claim to be human, or state a number, place, shift or PF status that is not in the job record. A line that fails is replaced by the engine's own line.
- Done: each turn is understand (model), decide (engine), speak (model words the engine's line naturally, reacting to what the caller said), check (code rejects any line that drops or adds a fact; the engine's line is spoken instead). sarvam-105b-conversations for both calls: median 0.52 s a turn, p90 0.79 s; 97% of the model's lines pass the check. The thinking model (sarvam-105b) was slower and returned empty replies, so it was not chosen.
- Tested with 26 off-script callers (wrong number, busy, are you a robot, lives in Mumbai, haggles on pay, asks about food, a yes that turns into a no, language switch, silence...): all pass with the model and with no model at all. Real example the check caught: asked for 18,000, the AI said "haan, 18,000…"; it was blocked and the engine's line spoken. Full detail: docs/voice-engine.md.

**Fallbacks (this is Build depth):**
- No API keys at all: the same call runs in the browser with speech recognition, so the demo never depends on a phone line.
- The model fails, times out or returns something invalid: that turn runs on the rules and the caller never notices.
- A model line fails a fact check: the engine's own line is spoken.
- Over the limits on the public link, or credits used up: the call runs fully in demo mode.
- Low confidence on an answer: ask again in simpler words, then as a yes or no question. Never more than twice, then move on.

**The real phone line:** a Sarvam Voice Agent on the agency's number relays every caller sentence to our server; the engine writes every line Riya speaks. So the phone call runs through the same engine the tests cover.

**Data and privacy:**
- A second call from the same number updates the same worker profile.
- A worker who joins a job is marked placed in the same transaction and never appears in the network for any agency.
- No phone number is shown in the network until the worker says yes on a call.

**Agency screens (laptop):** Today (calls this week, how many came after office hours, shortlisted, interviews, a needs-you list), Jobs, Post a job, Share job (the number and a ready WhatsApp message), each job's applicants with scorecard, recording and transcript, Hire from the Kaamyab network, Kaamyab leads, Plan.

**Analytics:**
- Calls after office hours: Today counts every call that came while the office was closed (18 of 49 this week in the demo data).
- Where to share, by kind of work: every caller is asked once where they heard about the number; answers are grouped (WhatsApp, poster, friend and so on). Guards come from WhatsApp groups, warehouse pickers from posters at the gate.
- Why a job is not filling: when fewer than 1 in 3 callers pass, the job names the must-have they fail most.

**Being built by Aditya:** a live system log panel beside the call during the demo, showing each turn as it happens (what was understood, each must-have pass or fail, fact checks, fallbacks). It makes the engine visible to mentors.

## 4. Business model (as built)

- Agencies pay for shortlisted candidates, never per call and never per placement. 30-day packs: Starter ₹2,999 for 30 candidates, Growth ₹8,999 for 100, Pro ₹19,999 for 250. Free trial: 5 candidates and 20 calls. A caller who is not a fit, or hangs up, is free.
- Urgent hiring from the network: calling a network worker uses 1 contact (₹100 for 10, ₹225 for 25, ₹399 for 50; 3 free to start). Each network worker who says yes costs ₹499.
- Why not per placement: the owner said once he has the worker's number he will not call him through us, so a placement cannot be verified.
- Cost side: Sarvam Voice Agents about ₹3.50 a minute plus telephony, so a 3-minute call is roughly ₹11; the number costs ₹59 per 30 days.

## 5. Validation (real, in their words)

One security agency owner in Pune, interviewed in December 2026, ran a live call in his office. Quotes (Hindi, with English):

- "अभी मुझे काम मिल रहा है जैसे रावेत साइड में, वहाँ पे मेरा कोई बेस ही नहीं है। तो उस टाइम पे मुझे ये काम आएगा।" / "Say I get work on the Ravet side, where I have no base at all. That is when this will help me."
- "बहुत से टाइम पे हम खुद भी मिल नहीं पाते लड़के। तो एक अदर ऑप्शन रहना बेटर हो जाता है।" / "Many times we can't find the boys ourselves. Having another option is better."
- "मुझे इस इवेंट पे ये तारीख से लेके ये तारीख तक 20 बाउंसर चाहिए। तो आपके पास जो डाटाबेस है, उससे कांटेक्ट करके…" / "I need 20 bouncers for this event, from this date to this date. You contact them from your database…"
- "अगर आपको शॉर्टलिस्टेड कैंडिडेट चाहिए, तो आपको इसका एक पर्टिकुलर पैकेज लेना पड़ेगा।" / "If you want shortlisted candidates, you take a particular package for it."
- "एक बार मेरे पास उस लड़के का फोन नंबर आया, तो मैं इस फोन से कॉल नहीं करूँगा।" / "Once I have the worker's number, I won't call him from this phone." (Why we charge per shortlisted candidate.)
- "पूरा लड़का एकदम 10-15 मिनट का तो नहीं करेगा।" / "No worker will sit through a 10 to 15 minute call." (Why one short question per turn.)

His pain is not routine hiring (that runs on his own guards' referrals); it is urgent hiring: a new site with no local base, festivals when guards go home (Diwali, Chhath, Durga Puja), events with a fixed date and a big headcount.

Security guards in Pune called the hiring line from their own phones on a night shift, in Hindi. Their quotes are still to be filled in (photos exist).

## 6. Market facts with sources

Figures are from press coverage and summaries; check the primary source before quoting on stage.

| Fact | Source |
|---|---|
| 90%+ of India's workforce is informally employed | Economic Survey 2022-23, PLFS (via The India Forum) |
| 31 crore unorganised workers on e-Shram; 94% earn under ₹10,000 a month | Ministry of Labour, Rajya Sabha reply, Nov 2025 (Devdiscourse); The India Forum |
| 15 crore Indians still use a feature phone | TRAI, Dec 2024 (Business Standard) |
| 10.6% of Indians speak English; 57% know Hindi | Census of India 2011 |
| 40% attrition in blue-collar jobs; 4 in 10 employed workers want to switch | WorkIndia survey, Oct 2024 (Business Standard) |
| 70 lakh+ people work in private security | FICCI and Grant Thornton, 2015 |
| After Diwali 2025, Surat's textile mills ran 30%+ short of workers | Apparel Resources |
| Vahan placed 1 lakh blue and grey-collar workers through the WhatsApp API, for large employers, paid per placement | Deccan Herald |

## 7. The deck that exists

A 22-slide deck, built as a Claude artifact (private link: https://claude.ai/artifact/Tydhb3L5w1JU2amDDKGx2r). The source files are in this repo folder at `deck/` (kept out of git because it has people's photos): `deck/project/deck.json`, `deck/project/deck.css`, `deck/project/slides/*.html`, images in `deck/img/`.

Order and what each says:

1. **cover**: One phone number that interviews every caller.
2. **usecase**: who pays, who calls, what they get.
3. **problem**: four cards from the owner (new site, festivals, events, callers drop off) plus the Surat line.
4. **facts**: six market numbers.
5. **gap**: a table of word of mouth, job boards, AI recruiters (Vahan), and Kaamyab.
6. **how**: the four steps (post, share, every caller interviewed, meet the shortlist).
7. **highlights**: six things that make it work (24x7 line, language, scoring engine, where to share, network, trust).
8. **language**: mitigating the language barrier, with a real Marathi exchange.
9. **engine**: fit, intent, tested and explainable.
10. **analytics**: after-hours calls, where to share, why a job is not filling.
11. **network**: who is in it, how agencies use it, privacy.
12. **valid**: transition to validation.
13. **v-owner-pain**, 14. **v-owner-pay**, 15. **v-owner-design**: the owner's quotes.
16. **v-worker**: guards on a night shift (two placeholder quotes to fill).
17. **v-more1**, 18. **v-more2**: placeholders for more validation (fill or delete).
19. **money**: packs and the network pricing.
20. **tech**: phone, Sarvam, engine, dashboard; the LLM converses, the engine decides.
21. **close**: the one-line close and the pilot ask (free 30 days with 5 to 10 Pune agencies).
22. **sources**.

## 8. What the deck still needs (against the grading)

1. **A risks slide (Round 2, 25%).** Nothing covers it today. Suggested rows, each a risk and how we handle it:
   - The AI mishears or misunderstands: must-haves are read back on the call, low confidence asks again in simpler words, every fact the model says is checked in code, and the engine, not the model, decides.
   - Fake job agents and trust: every call says Kaamyab never asks for money; pay, shift and "no fee" are read from the job record.
   - Keypad phones and no reading: one call is the whole journey.
   - Privacy: no number is shown until the worker says yes; placed workers never appear in the network; recordings and numbers never leave the agency's view.
   - Sarvam outage or no credits: the rules run the call alone; no keys at all, the browser call still works.
   - Agencies keep hiring by word of mouth: we do not replace it; we are for urgent hiring and after-hours calls, and the free trial lowers the cost of trying.
   - Cost per call: about ₹11 a call against ₹100 to ₹300 per shortlisted candidate in the packs.
2. **Competitive edge and the moat (Round 2, 25%).** The gap slide covers competitors. Add why voice wins for this user (feature phones, low English, workers call from roads and gates) and the moat: every call adds a consented worker to the network, so the network that fills the next urgent job grows with use; the agency's own data on where each kind of worker comes from.
3. **Build depth made visible (Round 1, 50%).** One slide or a short moment on: the fallbacks (section 3), the guardrails, 270 tests, the 26 off-script callers, and the live system log during the demo. Fix the tech slide if the numbers change (it says 247 tests; now 270).
4. **A second demo call that goes wrong on purpose (Live reliability, 20%).** The caller says "night shift nahi chalega" and Riya offers another open job on the same call; then a mid-interview question answered only from the job record. Add this to the demo plan.
5. **Fill or delete** the guard quotes (v-worker) and the two placeholder slides (v-more1, v-more2).

## 9. The demo

The demo script is `docs/final-demo-script.md` (about 7 minutes): log in, Today, post a security guard job in Wakad and add the question "Have you worked in a residential society before?", share it, a live call in Hindi, the applicant and scorecard, where to share, Hire from the network, close. A narrated browser version of the same script is `docs/demo-walkthrough.js`.

Closing line: "One number, answered day and night, in the worker's language. Every caller interviewed and scored. Every call grows the network that fills the next urgent job."

## 10. Design rules for any slide

- Palette "Workwear": night navy `#111a29`, uniform navy `#1d2b44`, concrete white page `#f4f2ed`, safety orange `#ef5b1c` (only for what is new or needs action; `#b8410e` for orange text on light), green only for good outcomes.
- Fonts: Instrument Sans, Mukta for Devanagari, IBM Plex Mono for numbers.
- No purple, no gradients or glows, no emoji, no exclamation marks.
- Copy: short and useful or nothing; no fine print; a slide must not repeat what the previous one said.

## 11. Team split

- Harshit: the presentation, and (in another chat) the voice engine: natural replies, off-script robustness, model choice.
- Aditya: the live system log panel for the demo.
