# The voice engine: how Riya understands, decides and speaks

This is how a turn of the call works, what keeps it safe off script, how it was tested and why this model and flow were chosen. Short version: the model understands and talks; plain code decides; every line the model writes is checked against the engine's line before the caller hears it.

## 1. One turn of the call

```
caller speaks
   │
   ▼
1. UNDERSTAND   sarvam-105b-conversations reads what was said into a fixed shape
                (area, Aadhaar yes/no, age, pay, start date, a question, "repeat", "a person"...)
                every value must quote the caller's own words; code checks the quote
   │
   ▼
2. DECIDE       the engine (server/engine/interview.js), plain code with unit tests:
                must-have pass/fail, what to ask next, fit, intent, outcome, the interview slot
                it writes the line Riya must get across (the "engine line")
   │
   ▼
3. SPEAK        sarvam-105b-conversations says the engine line in its own words and reacts
                to what the caller just said ("मॉल में दो साल, ठीक है। तो...")
   │
   ▼
4. CHECK        checkSpoken(): every fact kept, nothing added, one question, no promises
                pass  -> the model's line is spoken
                fail  -> the engine line is spoken instead (the caller never hears an unchecked fact)
```

Steps 1 and 3 are the model; steps 2 and 4 are code. The model never outputs a decision.

### Before this change

One model call per turn did both understanding and the reply, before the engine had decided the next step. Its reply often did not fit what the engine chose, so most lines fell back to fixed templates, and the read-back, terms, consent and outcome were always templates. Calls sounded scripted ("नौकरी की बातें: …").

### What the speaking step gets

- what the caller just said, and the last exchange only (with more, it reacted to older answers);
- the engine line for this moment;
- the job's facts only when the caller asked a question (otherwise it has nothing to add, so it cannot add a wrong fact);
- the caller's name only if none of the last three lines used it.

It is skipped when the engine is asking again after an answer it could not use (a reaction to words it did not understand would sound like it did), and for silence and button presses.

## 2. The checks on every spoken line (`checkSpoken`, `server/engine/conversation.js`)

A line is rejected, and the engine line spoken, if it:

| Rule | Example it stops |
|---|---|
| drops or changes a number of the engine line (pay, hours, days, job number, option numbers) | "16,500" said as "16,000"; a read-back cut to "सही है?" |
| adds a number, day, place, job or shift that is not in the engine line (or in the caller's words) | inventing interview days; "Wakad" to a caller from Hadapsar |
| loses "no fee", PF or Aadhaar, or says PF the wrong way round | "PF नहीं है" on a job that gives PF |
| answers a question the engine said to take to the agency | "खाना तो नहीं मिलेगा" instead of "I will ask QuickStaff" |
| repeats a rupee amount the caller asked for | "हाँ, 18,000…" to a caller haggling on pay |
| drops the question, asks a second one, or asks on a closing line | consent turned into a statement: "QuickStaff will call you" |
| promises a job, rejects, judges how they speak, or asks about religion, caste or family | "आपकी नौकरी पक्की है", "बहुत अच्छा जवाब" |
| claims to be human, or dodges "are you a robot?" | "अरे नहीं, मैं QuickStaff की तरफ से बात कर रही हूँ" |
| is in the wrong script or language, or has a garbled word | a Hindi reaction in an English call |
| takes longer than 2.5 seconds | (the engine line is spoken; the call never waits) |

The understanding step has its own checks (`checkSlot`): a value must quote the caller's words; a "yes" is dropped if the caller's words have a no-word; a "no" needs a no-word in the caller's words; a question back ("आप रोबोट हो क्या?") is neither a yes nor a no.

Every turn records whether the model's line was used, how long it took, and why it was rejected (`agent.spoken`, `agent.template`, `agent.speakIssues`, `agent.speakMs` on the stored turn), for the live system log.

## 3. Fallbacks, in order

| What fails | What happens | The caller notices |
|---|---|---|
| No API key at all | the whole call runs on the rules and templates; the browser call uses speech recognition | no |
| The understanding call fails, times out (3.5 s) or returns bad JSON | that turn runs on the rules | no |
| The speaking call fails, times out (2.5 s) or its line fails a check | the engine line is spoken | no (it sounds more formal) |
| Over the limits on the public link, or credits used up | the call runs in demo mode | no |
| An answer the engine cannot use | ask again in simpler words, then as yes or no, then move on (never more than twice) | yes, by design |

## 4. Engine fixes found by the off-script tests

These apply with or without a model:

- "है" / "हूँ" inside a sentence was read as a yes: "अभी मैं बिज़ी हूँ, बाद में कॉल करो" counted as having Aadhaar. Now these words count as a yes only in a short answer ("हाँ, है", "आधार है").
- A question back ("आप रोबोट हो क्या?") was taken by the model as "no Aadhaar", and the caller was turned down. Now a "no" needs a no-word in the caller's own words.
- "Busy, call me later" ends the call politely as a call back. "Wrong number" ends it politely.
- A caller who lives outside Pune (Mumbai, a village) is told once that the jobs are in Pune, then asked their area again.
- Without a model, a clear job question mid-call ("तनख्वाह कितनी मिलेगी?") is answered from the job record instead of "sorry, I didn't catch that".
- Hinglish number words with long vowels ("pachees", "battees") and weekdays said in English but written in Devanagari ("मंडे") are understood.

### Going back, and asking about a job (from two live calls on 12 Dec)

Two real calls went wrong: a caller corrected his name two questions later and it was saved as the work he wanted, so every answer after it landed one step off; another asked "बैंक्वेट वाले का बताइए" (tell me about the banquet one) and was told there were no openings. Now:

- **Change any earlier answer, at any step.** "मेरा नाम हर्षित है", "नहीं, मैं हडपसर में रहता हूँ", "उम्र बत्तीस नहीं, अट्ठाईस है": the engine changes that answer, says it back in one line ("माफ़ कीजिए, हर्षित जी।", "ठीक है, आप हडपसर में रहते हैं।") and asks the question they were on again. It is never taken as the answer to the current question. A new area while choosing a job reads the jobs again, nearest first. A must-have changed after the read-back is checked again; a new fail sends the call to review (`applyChange` in `interview.js`; the read-back and terms keep their own "fix one item" flow).
- **Ask about a job in the list.** "बैंक्वेट वाले का बताइए", "पहले वाले में क्या करना है?": Riya reads that job from the record (the work, pay, shift, dates) and asks "क्या यह नौकरी चाहिए?". Yes picks it; no reads the list again. The general questions start only after a clear "none of these".
- **Work we have no job for** ("मैं सॉफ्टवेयर इंजीनियर हूँ") is saved in the caller's words, not read as a yes.
- **Day-paid work** (banquet, events) is asked as pay per day in the general questions too.
- **The speaking check** now also rejects a line that claims something was saved or corrected, or that there are no openings, when the engine line does not say so.

**For the agency:** two views. **Jobs** lists callers under each job. **Callers** lists every call to the line with the flag "Listed job?": Yes opens the caller under that job; No opens their profile card (what they want, experience, area, Aadhaar, age, expected pay), labelled "Wanted other work", never "Not fit". Filters: Everyone / Interested in a listed job / Wanted other work, one job, status. Today has a "Wanted other work" card that links to Callers. These callers never appear in this agency's Kaamyab leads; other agencies and shops find them in the network if they agreed to more calls and named work Kaamyab knows (`allCallers`, `generalProfile` in `server/agency.js`).

## 5. How it was tested

`npm run eval:calls` plays 30 whole hiring-line calls, each with a caller a mentor might be:

plain Hindi; several answers in one go; a question in the middle of the must-haves; cannot do the night shift; "repeat that" twice; wants a person; Hindi in English letters; names a landmark, not an area; corrects the age at the read-back; asks something the job record does not have; "are you a robot?"; is 17; wants more pay; goes silent; "any job"; says the job number; a whole call in Marathi; a whole call in English; filler words and half-heard answers; a "yes" that turns into a "no"; switches language mid-call; lives in Mumbai; a long rambling answer with the age inside; busy, call later; wrong number; tries to negotiate the pay; corrects the name two steps later (a live call); asks what a listed job involves (a live call); changes the area while choosing; changes the age later.

Each call is checked for what must be right (it ends with no loop, a no stays a no, the right answers are saved, nothing is invented), and every line is written to a transcript to read. Model calls are spaced out to stay under Sarvam's rate limit, so times are the model's own.

```
npm run eval:calls                                   understand + speak (the live setup)
npm run eval:calls -- --mode rules                   no model (works without a key)
npm run eval:calls -- --mode understand              the setup before this change
npm run eval:calls -- --speak-model sarvam-105b --reasoning low
npm run eval:calls -- --only robot,negotiate --out report.md
```

Unit tests (no network): `server/tests/speak.test.js` (the spoken-line checks), `server/tests/offscript.test.js` (the engine fixes), plus every earlier engine test. `npm test`: 289 pass.

## 6. Results and the choice

| Setup | Checks passed | Time per turn (model) | Model lines used |
|---|---|---|---|
| Rules only, no model | 65/65 | ~0 | n/a |
| Understand only (before) | 65/65 | median 0.29 s, p90 0.56 s | replies mostly replaced by templates |
| Understand + speak, sarvam-105b-conversations | 65/65 (after the last fix; see below) | median 0.52 s, p90 0.79 s | 97% (418/433) |
| Understand + speak, sarvam-105b (thinking, low), 8 callers | 22/22 | median 0.60 s, p90 0.87 s | 79% (16 empty replies: it spent its tokens thinking) |

Sarvam's API offers only these two chat models now (`sarvam-m` and the 30B models are retired).

**Chosen: understand + speak, both with `sarvam-105b-conversations`.** It is as accurate as the thinking model on every check, faster, and passes the fact check far more often; the thinking model adds time and empty replies and nothing a caller would notice. The speaking step adds about 0.2 to 0.25 seconds a turn, which is what makes the call sound like a conversation instead of a form.

The last full runs each caught one real problem, which is now fixed, tested and rechecked on the model: the model took "आप रोबोट हो क्या?" as "no Aadhaar"; it answered "खाना मिलेगा?" with "no food" instead of "I will ask the agency"; and it said "हाँ, 18,000…" to a caller haggling on pay. Each became a rule in the checks, so it cannot recur.

How the speaking prompt got there: the first version passed the fact check 48% of the time (it volunteered facts, invented interview days, said "no PF" for a job with PF, turned the consent question into a statement). Giving it the job facts only when the caller asked, only the last exchange, and examples per language took it to 97%, and every rejection left is the check doing its job.

## 7. Settings

| Variable | Default | What it does |
|---|---|---|
| `CONVERSATION_MODE` | `llm` with a key | `rules` turns both model calls off |
| `SPEAK` | on in LLM mode | `off` keeps understanding but speaks the engine lines |
| `SARVAM_SPEAK_MODEL` | `sarvam-105b-conversations` | the speaking model |
| `SARVAM_CONVERSE_TIMEOUT_MS` | 3500 | after this, the turn runs on the rules |
| `SARVAM_SPEAK_TIMEOUT_MS` | 2500 | after this, the engine line is spoken |

## 8. Files

- `server/engine/conversation.js`: the understanding context and checks (`checkSlot`, `validateTurn`), the speaking context, prompt and checks (`buildSpeakContext`, `checkSpoken`, `applySpoken`).
- `server/prompts/interviewer_system.md`: the understanding prompt. `server/prompts/speaker_system.md`: the speaking prompt.
- `server/providers/sarvam-converse.js`: the two Sarvam calls (`converse`, `speak`).
- `server/service.js`: `submitTurn` runs understand, decide, speak (`speakResult`).
- `scripts/eval-calls.mjs`: the off-script calls.

## 9. What to say in the demo

- "The AI talks; plain code decides. Every line Riya speaks is checked against the job record before the caller hears it; if the AI drops the pay or adds a fact, the engine's own line is spoken instead."
- "We tested it with 30 off-script callers: wrong number, busy, are you a robot, lives in Mumbai, haggles on pay, a yes that turns into a no, changes their name or area halfway. It holds up with the AI, and with no AI at all."
