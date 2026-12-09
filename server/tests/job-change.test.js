// "I want a different job" on the hiring line, at any step: the engine goes back to the job list
// (without the kind of work turned down), or says which kinds are open and notes what they want.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../db.js';
import { seedIfEmpty } from '../seed.js';
import { answerCall, startLineCall, submitTurn, ctxFor } from '../service.js';
import { createState, respond, start, familyOf } from '../engine/interview.js';
import { extractJobChange, wantsOptOut } from '../engine/extract.js';

await seedIfEmpty({ quiet: true });

const CTX = ctxFor('', 'quickstaff');
const famOfJob = (id, ctx = CTX) => familyOf(ctx.jobs.find((j) => j.id === id).role_key);

/** Plays answers through the engine; returns the last state and the last bot message. */
function play(answers, { ctx = CTX, lang = 'hi', from = null } = {}) {
  let s = from || start(createState({ job: null, lang, flow: 'line' }), ctx).state;
  let last = null;
  for (const a of answers) {
    const input = typeof a === 'string' ? { text: a, confidence: 0.9, at: 1000 } : { confidence: 0.9, at: 1000, ...a };
    const r = respond(s, input, ctx);
    s = r.state;
    last = r.messages[r.messages.length - 1];
  }
  return { s, last };
}

const TO_LIST = ['हिंदी', 'तनीषा', 'खराडी', 'सिक्योरिटी'];
const TO_217 = [...TO_LIST, 'पहला'];

// ------------------------------------------------------------------ the words

test('extractJobChange: "other than X", "leave X", "X nahi", "another job", and "I want Y"', () => {
  assert.deepEqual(extractJobChange('सिक्योरिटी के अलावा कोई सी जॉब है?').exclude, ['security_guard']);
  const x = extractJobChange('नहीं सिक्योरिटी छोड़िए क्या आपके पास दूसरी कोई सी जॉब है?');
  assert.deepEqual(x.exclude, ['security_guard']);
  assert.equal(x.other, 'strong');
  assert.deepEqual(extractJobChange('सिक्युरिटी सोडून दुसरं काही आहे का').exclude, ['security_guard']);
  assert.deepEqual(extractJobChange('anything other than security').exclude, ['security_guard']);
  const y = extractJobChange('सिक्योरिटी नहीं, हाउसकीपिंग चाहिए');
  assert.deepEqual(y.exclude, ['security_guard']);
  assert.deepEqual(y.want, ['housekeeping']);
  assert.equal(extractJobChange('दूसरी नौकरी').other, 'weak', '"दूसरी" alone may be "the second one"');
  assert.equal(extractJobChange('हाँ ठीक है'), null);
  assert.equal(extractJobChange('मैंने तीन साल सिक्योरिटी में काम किया'), null, 'experience is not a change');
  assert.equal(extractJobChange('सिक्योरिटी में कोई दिक्कत नहीं'), null);
  assert.equal(extractJobChange('सिक्योरिटी का काम नहीं किया'), null, '"have not done security work" is about the past');
  assert.deepEqual(extractJobChange('सिक्योरिटी की नौकरी नहीं चाहिए').exclude, ['security_guard']);
});

test('"I don\'t want a security job" turns down security, it does not stop every call', () => {
  assert.equal(wantsOptOut('सिक्योरिटी की नौकरी नहीं चाहिए'), false);
  assert.equal(wantsOptOut('मुझे नौकरी नहीं चाहिए'), true);
  assert.equal(wantsOptOut('मुझे कॉल मत करो'), true);
});

// ------------------------------------------------------------------ the call

test('the work question names only the kinds of work with open jobs, and never "for example"', () => {
  const hkOnly = { ...CTX, jobs: CTX.jobs.filter((j) => j.role_key === 'housekeeping') };
  const { s, last } = play(['हिंदी', 'तनीषा', 'खराडी'], { ctx: hkOnly });
  assert.equal(s.step, 'work');
  assert.match(last.text, /हाउसकीपिंग/);
  assert.doesNotMatch(last.text, /सिक्योरिटी|वेयरहाउस|जैसे|नंबर/);
  assert.match(last.text_en, /Right now we have housekeeping jobs/);
  const all = play(['English', 'Tanisha', 'Kharadi']).last;
  assert.match(all.text_en, /security, housekeeping, warehouse and waiter jobs/);
});

test('Tanisha at the list: "other than security?" reads out the other jobs, it does not pick security', () => {
  const { s, last } = play([...TO_LIST, 'सिक्योरिटी के अलावा कोई सी जॉब है?']);
  assert.equal(s.step, 'pick');
  assert.equal(s.jobId, null);
  assert.ok(s.picks.length >= 1);
  for (const id of s.picks) assert.notEqual(famOfJob(id), 'security', `${id} is not a security job`);
  assert.doesNotMatch(last.text, /सिक्योरिटी/);
  assert.match(last.text, /हाउसकीपिंग/);
});

test('Tanisha mid-call: "leave security, any other job?" at the shift question goes back to the list', () => {
  const at217 = play(TO_217).s;
  assert.equal(at217.jobId, 'job-217');
  assert.equal(at217.step, 'shift');
  const { s, last } = play(['नहीं सिक्योरिटी छोड़िए क्या आपके पास दूसरी कोई सी जॉब है?'], { from: at217 });
  assert.equal(s.step, 'pick');
  assert.equal(s.jobId, null);
  assert.equal(s.answers.shift, undefined, 'the "no" was not saved as a shift answer for 217');
  assert.deepEqual(s.declinedJobs, ['job-217']);
  for (const id of s.picks) assert.notEqual(famOfJob(id), 'security');
  assert.doesNotMatch(last.text, /recruiter|आधार/);
  // She picks housekeeping by name and the interview is about that job now.
  const next = play(['हाउसकीपिंग वाली'], { from: s }).s;
  assert.equal(famOfJob(next.jobId), 'housekeeping');
  assert.equal(next.step, 'shift');
});

test('a switch late in the call keeps what is about the worker (Aadhaar, age, pay) and does not ask it again', () => {
  // Baner: close to job 217, so the must-haves pass and the call reaches the role questions.
  const late = play(['हिंदी', 'तनीषा', 'बाणेर', 'सिक्योरिटी', 'पहला', 'हाँ', 'हाँ है', 'अट्ठाईस', 'हाँ']).s;
  assert.equal(late.jobId, 'job-217');
  assert.ok(['q1', 'q2', 'pay'].includes(late.step), late.step);
  const { s } = play(['मुझे हाउसकीपिंग का काम चाहिए'], { from: late });
  assert.equal(s.step, 'pick');
  assert.equal(s.answers.readbackConfirmed, undefined);
  const picked = play(['पहला'], { from: s }).s;
  assert.equal(famOfJob(picked.jobId), 'housekeeping');
  const after = play(['हाँ'], { from: picked }).s; // shift for the new job
  assert.equal(after.answers.aadhaar.has, true, 'Aadhaar filled in from earlier');
  assert.equal(after.answers.age.value, 28, 'age filled in from earlier');
  assert.equal(after.step, 'readback', 'straight to the read-back: every must-have is still confirmed');
});

test('no such job: says which kinds are open; "yes" takes one of those', () => {
  const { s, last } = play([...TO_LIST.slice(0, 3), 'डिलीवरी का काम']);
  assert.equal(s.step, 'prefer');
  assert.match(last.text, /डिलीवरी की कोई नौकरी नहीं/);
  assert.match(last.text_en, /no delivery jobs, only security, housekeeping, warehouse and waiter jobs/);
  const yes = play(['हाँ'], { from: s }).s;
  assert.equal(yes.step, 'pick');
  assert.ok(yes.picks.length >= 1);
});

test('no such job: the work they want is noted, then pool consent, then not fit (no job)', () => {
  const { s } = play([...TO_LIST.slice(0, 3), 'डिलीवरी का काम']);
  const noted = play(['नहीं, डिलीवरी ही चाहिए'], { from: s });
  assert.equal(noted.s.step, 'pool');
  assert.match(noted.last.text_en, /I have noted delivery work/);
  assert.match(noted.last.text_en, /Can we call you about other jobs/);
  assert.deepEqual(noted.s.answers.wantedWork.roles, ['delivery']);
  const end = play(['हाँ'], { from: noted.s }).s;
  assert.equal(end.outcome, 'not_fit');
  assert.equal(end.answers.pool.consent, true);
});

test('an agency with only security jobs: "other than security?" says so and offers them, it never asks for other numbers', () => {
  const secOnly = { ...CTX, jobs: CTX.jobs.filter((j) => familyOf(j.role_key) === 'security') };
  const { s, last } = play([...TO_LIST, 'सिक्योरिटी के अलावा कोई जॉब है?'], { ctx: secOnly });
  assert.equal(s.step, 'prefer');
  assert.match(last.text, /सिर्फ़ सिक्योरिटी की नौकरियाँ/);
  assert.doesNotMatch(last.text, /हाउसकीपिंग|वेयरहाउस|नंबर/);
  const back = play(['हाँ ठीक है'], { from: s, ctx: secOnly }).s;
  assert.equal(back.step, 'pick');
  for (const id of back.picks) assert.equal(famOfJob(id, secOnly), 'security');
});

test('at the list, "दूसरी नौकरी" is still "the second one", and naming a listed kind still picks it', () => {
  const second = play([...TO_LIST, 'दूसरी नौकरी']).s;
  assert.ok(second.jobId, 'a job was picked');
  assert.equal(second.picks.indexOf(second.jobId), 1);
  // A kind of work that is open but was not in the list read out: its jobs are read out next.
  const asked = play(['हिंदी', 'तनीषा', 'खराडी', 'कोई भी काम', 'हाउसकीपिंग वाली']).s;
  assert.equal(asked.step, 'pick');
  for (const id of asked.picks) assert.equal(famOfJob(id), 'housekeeping');
});

test('"I don\'t want a security job" mid-call switches; it is not an opt-out', () => {
  const { s } = play(['सिक्योरिटी की नौकरी नहीं चाहिए'], { from: play(TO_217).s });
  assert.equal(s.done, false);
  assert.notEqual(s.optOut, true);
  assert.equal(s.step, 'pick');
});

test('LLM mode: the model\'s JOB_CHANGE intent leaves the job even in words the rules do not know', () => {
  const at217 = play(TO_217).s;
  const turn = { intent: 'JOB_CHANGE', topic: null, slots: {}, rejected: [], reply: null, reply_en: null };
  const { s } = play([{ text: 'ये वाला मेरे बस का नहीं', turn }], { from: at217 });
  assert.equal(s.step, 'pick');
  assert.deepEqual(s.declinedJobs, ['job-217']);
  for (const id of s.picks) assert.notEqual(famOfJob(id), 'security');
});

test('the job-call flow (one job, not the hiring line) never switches', () => {
  const job = CTX.jobs.find((j) => j.id === 'job-214');
  let s = start(createState({ job, lang: 'hi', name: 'Ravi' }), { ...CTX, job }).state;
  s = respond(s, { text: 'हाँ', confidence: 0.9 }, { ...CTX, job }).state;
  s = respond(s, { text: 'सिक्योरिटी के अलावा कोई जॉब है?', confidence: 0.9 }, { ...CTX, job }).state;
  assert.equal(s.jobId, 'job-214');
});

test('the saved call follows the switch: job_id moves to the new job', async () => {
  const id = startLineCall({ agencyId: 'quickstaff', lang: 'hi', phone: '9700099001', channel: 'inbound_call' });
  answerCall(id);
  for (const a of [...TO_217, 'सिक्योरिटी छोड़िए, हाउसकीपिंग चाहिए']) await submitTurn(id, { text: a, confidence: 0.9 });
  assert.equal(store.getCandidate(id).job_id, '', 'no job while she chooses again');
  await submitTurn(id, { text: 'हाँ', confidence: 0.9 }); // one housekeeping job: "shall we talk about it?"
  const c = store.getCandidate(id);
  assert.equal(famOfJob(c.job_id), 'housekeeping');
});
