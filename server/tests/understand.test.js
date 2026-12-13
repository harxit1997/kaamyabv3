// The simple flow (13 Dec): the model listens and understands every turn with the jobs' facts; the
// engine follows the questions. A question about the jobs is answered from their facts; something
// Riya cannot do gets "Sorry, I cannot do this"; then "Shall we continue with the interview?". Yes
// goes on from the next question left, no ends the call ("call this number any time"). The model
// never decides: its labels and answers are checked here, and the engine acts on them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedIfEmpty } from '../seed.js';
import * as store from '../db.js';
import { ctxFor, startLineCall, answerCall, submitTurn } from '../service.js';
import { createState, respond, start } from '../engine/interview.js';
import { buildUnderstandContext, checkAnswer, validateUnderstand, jobLine } from '../engine/understand.js';
import { endEvents } from '../engine/trace.js';
import { sameOrLonger, startPhone, phoneTurn } from '../voice-line.js';

await seedIfEmpty({ quiet: true });
const CTX = ctxFor('', 'quickstaff');
const OPEN = CTX.jobs.filter((j) => j.status === 'open' && !j.private);
const UC = buildUnderstandContext({ lang: 'en', paused: false }, CTX, { question: 'Where do you live?', jobs: OPEN });
const UCP = { ...UC, paused: true };

function play(turns) {
  let s = start(createState({ job: null, flow: 'line' }), CTX).state;
  const said = [];
  let last;
  for (const t of turns) {
    const [text, understood] = Array.isArray(t) ? t : [t, undefined];
    const r = respond(s, { text, confidence: 0.9, at: 1, understood }, CTX);
    s = r.state;
    said.push(...r.messages);
    last = r;
  }
  return { s, said, last: said.at(-1), done: last?.done };
}
const U = (kind, extra = {}) => ({ kind, value: null, language: null, reply: null, reply_en: null, issues: [], ...extra });

// ---------------------------------------------------------------- the model's output is checked

test('the jobs context has every open job with its facts, in the names the call itself says', () => {
  const uc = buildUnderstandContext({ lang: 'hi' }, CTX, { jobs: OPEN });
  assert.match(uc.jobsText, /Security guard in Wakad \(say: सिक्योरिटी गार्ड, वाकड\); 16,500 rupees a month/);
  assert.equal(uc.jobsText.split('\n').length - 1, OPEN.length);
  assert.match(jobLine(OPEN.find((j) => j.role_key === 'bouncer'), CTX.agency), /food given/);
});

test('a job answer is spoken only if every number and place is in the job records (or the caller said it)', () => {
  assert.deepEqual(checkAnswer('Security guard in Wakad pays 16,500 rupees a month.', UC), []);
  assert.match(checkAnswer('Security guard in Wakad pays 18,000 rupees a month.', UC).join(), /18000 not in the job records/);
  assert.match(checkAnswer('There is a security job in Aundh.', UC).join(), /Aundh not in the job records/);
  assert.deepEqual(checkAnswer('No job pays 50,000 rupees a month.', UC, 'any job which pays 50000?'), [], 'the caller\'s own number');
  assert.match(checkAnswer('I do not have that information.', UC).join(), /no answer in the records/);
  assert.match(checkAnswer('You will get the job, pakka.', UC).join(), /promises/);
  assert.match(checkAnswer('Yes. There is food. And PF. And a room.', UC).join(), /more than 2 sentences/);
  assert.match(checkAnswer('Security pays 16,500. Do you want it?', UC).join(), /asks a question/);
});

test('labels are checked: "continue" only after "shall we continue?", an unknown language is "cannot"', () => {
  assert.equal(validateUnderstand({ kind: 'CONTINUE_YES', value: 'yes', language: null, reply: null, reply_english: null }, UC).kind, 'ANSWER');
  assert.equal(validateUnderstand({ kind: 'CONTINUE_NO', value: null, language: null, reply: null, reply_english: null }, UCP).kind, 'CONTINUE_NO');
  assert.equal(validateUnderstand({ kind: 'LANGUAGE', value: null, language: 'Marathi', reply: null, reply_english: null }, UC).language, 'mr');
  assert.equal(validateUnderstand({ kind: 'LANGUAGE', value: null, language: 'punjabi', reply: null, reply_english: null }, UC).kind, 'CANNOT');
  const bad = validateUnderstand({ kind: 'JOB_QUESTION', value: null, language: null, reply: 'The pay is 25,000.', reply_english: '' }, UC);
  assert.equal(bad.reply, null, 'a made-up number is never spoken');
  assert.ok(bad.issues.length);
  assert.equal(validateUnderstand({ kind: 'MAYBE' }, UC), null);
});

// ---------------------------------------------------------------- the engine acts on the label

test('a job question at any step: the checked answer, then "Shall we continue with the interview?"', () => {
  const ans = U('JOB_QUESTION', { reply: 'Yes, security guard in Wakad, 16,500 rupees a month.', reply_en: 'Yes, security guard in Wakad, 16,500 rupees a month.' });
  const { s, last } = play(['English', 'Tanisha', ['any security jobs?', ans]]);
  assert.equal(last.text, 'Yes, security guard in Wakad, 16,500 rupees a month. Shall we continue with the interview?');
  assert.equal(s.paused, true);
  assert.equal(s.step, 'area', 'the step does not move');
});

test('a job question the model could not answer: the engine answers from the records', () => {
  const { last } = play(['English', 'Tanisha', ['any security jobs', U('JOB_QUESTION')]]);
  assert.match(last.text, /Security guard in Wakad, 16,500 rupees a month.*Shall we continue with the interview\?$/);
  const none = play(['English', 'Tanisha', ['how old is your company', U('JOB_QUESTION')]]);
  assert.match(none.last.text, /^Sorry, I do not have this information right now\. I will ask QuickStaff and let you know\. Shall we continue/);
  assert.ok(none.s.answers.otherQuestions.includes('how old is your company'), 'noted for the agency');
});

test('something Riya cannot do: "Sorry, I cannot do this. Shall we continue with the interview?"', () => {
  const { s, last } = play(['English', 'Tanisha', ['send it on WhatsApp', U('CANNOT')]]);
  assert.equal(last.text, 'Sorry, I cannot do this. Shall we continue with the interview?');
  assert.equal(s.paused, true);
  const lang = play(['English', 'Tanisha', ['can we talk in Tamil', U('CANNOT', { language: 'tamil' })]]);
  assert.match(lang.last.text, /^Sorry, I can only speak Hindi, Marathi and English\./);
  assert.ok(lang.s.answers.otherLanguages.some((l) => /tamil/i.test(l)));
});

test('yes goes on from the next question left; no ends the call: "call this number any time"', () => {
  const base = ['English', 'Tanisha', ['send it on WhatsApp', U('CANNOT')]];
  const yes = play([...base, ['yes', U('CONTINUE_YES')]]);
  assert.equal(yes.last.text, 'Okay, let us continue. Where do you live? Please tell me your area.');
  assert.equal(yes.s.paused, false);
  const no = play([...base, ['no', U('CONTINUE_NO')]]);
  assert.equal(no.last.text, 'Okay. You can call this number any time for jobs. Thank you.');
  assert.equal(no.done, true);
  assert.equal(no.s.outcome, 'callback');
  const answer = play([...base, ['Wakad', U('ANSWER', { value: 'Wakad' })]]);
  assert.equal(answer.s.answers.area.key, 'wakad', 'answering the question they were on also goes on');
});

test('later in the interview, yes goes back to the question that was left (no step skipped or repeated)', () => {
  const ans = U('JOB_QUESTION', { reply: 'Food is given in the bouncer job.', reply_en: 'Food is given in the bouncer job.' });
  const base = ['English', 'Tanisha', 'Wakad', 'security', 'Security guard in Wakad', 'yes'];
  const before = play(base).s.step;
  const { s, last } = play([...base, ['is there food', ans], ['ok', U('CONTINUE_YES')]]);
  assert.equal(s.step, before);
  assert.match(last.text, /^Okay, let us continue\./);
});

test('without a key (rules only) the same flow: a bare "no" to "shall we continue?" ends the call', () => {
  const r = play(['हिंदी', 'रमेश', 'पैसे देने पड़ेंगे क्या?', 'नहीं']);
  assert.equal(r.done, true);
  assert.match(r.last.text, /कभी भी इसी नंबर पर कॉल कर सकते हैं/);
  const go = play(['हिंदी', 'रमेश', 'पैसे देने पड़ेंगे क्या?', 'हाँ']);
  assert.match(go.last.text, /आगे बढ़ते हैं। आप कहाँ रहते हैं\?/);
  const more = play(['English', 'Tanisha', 'is there any fee?', 'no more questions']);
  assert.match(more.last.text, /^Okay, let us continue\./);
});

// ---------------------------------------------------------------- the service, with a fake model

test('the service asks the model before a job is picked, and never lets it choose a job for the caller', async () => {
  const id = startLineCall({ agencyId: 'quickstaff' });
  answerCall(id);
  const seen = [];
  const understand = async (uc, text) => {
    seen.push(uc);
    if (text === 'yes') return { ok: true, ms: 1, data: { kind: 'ANSWER', value: 'Security supervisor in Baner', language: null, reply: null, reply_english: null } };
    return { ok: true, ms: 1, data: { kind: 'ANSWER', value: text, language: null, reply: null, reply_english: null } };
  };
  for (const t of ['English', 'Tanisha', 'Wakad', 'security']) await submitTurn(id, { text: t, confidence: 0.9 }, { understand });
  assert.ok(seen.length >= 4);
  assert.match(seen[0].jobsText, /Security guard in Wakad/);
  const v = await submitTurn(id, { text: 'yes', confidence: 0.9 }, { understand });
  assert.equal(v.step, 'pick', '"yes" to a list of two is not a choice; the model\'s guess is not used');
});

test('a model that fails or times out: the turn runs on the rules', async () => {
  const id = startLineCall({ agencyId: 'quickstaff' });
  answerCall(id);
  const understand = async () => ({ ok: false, reason: 'timeout', ms: 3500 });
  const v = await submitTurn(id, { text: 'English', confidence: 0.9 }, { understand });
  assert.equal(v.step, 'name');
});

// ---------------------------------------------------------------- the phone line

test('half a sentence, then the whole: one turn; the same sentence again within 4 s: the same reply', async () => {
  assert.equal(sameOrLonger('Yes I have but.', 'Yes, I have, but first please tell me'), 'longer');
  assert.equal(sameOrLonger('My name is Tanisha.', 'My name is Tanisha'), 'same');
  assert.equal(sameOrLonger('हाँ', 'हाँ'), null, 'a short "yes" twice can answer two questions');
  let t = Date.now() + 10_000_000;
  const s = startPhone({ caller: '9822011777', interaction_id: 'int-merge' });
  await phoneTurn({ call_id: s.call_id, said: 'English' }, (t += 5000));
  const a = await phoneTurn({ call_id: s.call_id, said: 'My name is Tanisha.' }, (t += 5000));
  const b = await phoneTurn({ call_id: s.call_id, said: 'My name is Tanisha' }, (t += 3000));
  assert.equal(b.say, a.say, 'Sarvam sent it twice: not read as the area');
  assert.equal(store.getCandidate(s.call_id).state.step, 'area');
  // "I live in" ... then "I live in Wakad": the whole sentence answers.
  await phoneTurn({ call_id: s.call_id, said: 'I live in' }, (t += 6000));
  await phoneTurn({ call_id: s.call_id, said: 'I live in Wakad' }, (t += 3000));
  const st = store.getCandidate(s.call_id).state;
  assert.equal(st.answers.area?.key, 'wakad');
  assert.equal(st.step, 'work');
});

test('a caller who wanted none of the jobs ends as "Wanted other work" on the live screen, never "Not fit"', () => {
  const ev = endEvents(null, { general: true, jobId: null, outcome: 'not_fit' });
  assert.equal(ev.find((e) => e.type === 'outcome').data.outcome, 'other_work');
});

// ---- test call 14:26 (13 Dec): "हिंदी नहीं समझ रही वो। मराठी हटाई।" switched the call to Marathi
// although the model read it as not a request; "One" was saved as the name; "सब बोला हुआ है" twice
// got "no job in that area".

test('with the model, a language named in passing does not switch the call; only its LANGUAGE label does', () => {
  const said = 'सब बोला हुआ है। हो गया। हिंदी नहीं समझ रही वो। मराठी हटाई।';
  const { s } = play(['हिंदी', 'रमेश', [said, U('CANNOT')]]);
  assert.equal(s.lang, 'hi');
  const asked = play(['हिंदी', 'रमेश', ['मराठी में बोलो', U('LANGUAGE', { language: 'mr' })]]);
  assert.equal(asked.s.lang, 'mr');
  const rules = play(['हिंदी', 'रमेश', 'मराठी में बोलो']);
  assert.equal(rules.s.lang, 'mr', 'without a model the keyword rule still switches');
});

test('number words ("One") are never a name', () => {
  for (const t of ['One', 'वन', 'एक']) {
    const { s } = play(['हिंदी', t]);
    assert.equal(s.name, '', t);
    assert.equal(s.step, 'name', t);
  }
});

test('no place named ("सब बोला हुआ है" twice): never "no job in that area"', () => {
  const { said, s } = play(['हिंदी', 'रमेश', 'सब बोला हुआ है।', 'सब बोला हुआ है।']);
  assert.doesNotMatch(said.map((m) => m.text).join(' '), /उस इलाके में अभी हमारी कोई नौकरी नहीं/);
  assert.notEqual(s.answers.area?.unknown, true);
  const withModel = play(['हिंदी', 'रमेश', ['सब बोला हुआ है।', U('ANSWER')], ['सब बोला हुआ है।', U('ANSWER')]]);
  assert.doesNotMatch(withModel.said.map((m) => m.text).join(' '), /उस इलाके में अभी हमारी कोई नौकरी नहीं/);
});

test('the Sarvam agent prompt: never answers or apologises itself, waits for the whole sentence, keys are not options', async () => {
  const { AGENT_PROMPT } = await import('../voice-line.js');
  assert.match(AGENT_PROMPT, /Never answer it yourself/);
  assert.match(AGENT_PROMPT, /no\s+"okay", "sorry", "maaf kijiye"/);
  assert.match(AGENT_PROMPT, /Let the caller finish the whole sentence/);
  assert.match(AGENT_PROMPT, /because they name a language/);
  assert.doesNotMatch(AGENT_PROMPT, /one, two or three/);
});
