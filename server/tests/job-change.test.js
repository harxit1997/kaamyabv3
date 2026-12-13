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

// These tests were written for the security, housekeeping, warehouse and waiter jobs; the later
// hospitality demo jobs (218 cafe waiters, 220 bouncers, 221 banquet servers) are left out here.
const HOSPITALITY = new Set(['job-218', 'job-220', 'job-221']);
const CTX = (() => { const c = ctxFor('', 'quickstaff'); return { ...c, jobs: c.jobs.filter((j) => !HOSPITALITY.has(j.id)) }; })();
const famOfJob = (id, ctx = CTX) => familyOf(ctx.jobs.find((j) => j.id === id).role_key);

/** Plays answers through the engine; returns the last state and the last bot message. */
function play(answers, { ctx = CTX, lang = 'hi', from = null } = {}) {
  let s = from || start(createState({ job: null, lang, flow: 'line' }), ctx).state;
  let last = null;
  let said = '';
  for (const a of answers) {
    const input = typeof a === 'string' ? { text: a, confidence: 0.9, at: 1000 } : { confidence: 0.9, at: 1000, ...a };
    const r = respond(s, input, ctx);
    s = r.state;
    last = r.messages[r.messages.length - 1];
    said = r.messages.map((m) => m.text_en || '').join(' ');
  }
  return { s, last, said };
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
  const { s, last } = play(['हिंदी', 'तनीषा', 'वाकड'], { ctx: hkOnly });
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
  assert.match(last.text, /डिलीवरी की नौकरी नहीं/);
  assert.match(last.text_en, /no delivery jobs right now, only security, housekeeping, warehouse and waiter jobs/);
  const yes = play(['हाँ'], { from: s }).s;
  assert.equal(yes.step, 'pick');
  assert.ok(yes.picks.length >= 1);
});

test('no such job: the work they want is noted, then the general profile, then pool consent (no job)', () => {
  const { s } = play([...TO_LIST.slice(0, 3), 'डिलीवरी का काम']);
  const noted = play(['नहीं, डिलीवरी ही चाहिए'], { from: s });
  // The kind of work is known, so the profile starts at past work (never asks the work again).
  assert.equal(noted.s.step, 'g_exp');
  assert.match(noted.said, /I have noted delivery work/);
  assert.match(noted.said, /Where have you worked before/);
  assert.deepEqual(noted.s.answers.wantedWork.roles, ['delivery']);
  const prof = play(['दो साल स्विगी में डिलीवरी की', 'हाँ', '24', '15000', 'कल से'], { from: noted.s });
  assert.equal(prof.s.step, 'pool');
  assert.equal(prof.s.answers.aadhaar.has, true);
  assert.equal(prof.s.answers.age.value, 24);
  assert.equal(prof.s.answers.pay.value, 15000);
  assert.ok(prof.s.answers.join.key);
  assert.match(prof.s.answers.experience.text, /स्विगी/);
  const end = play(['हाँ'], { from: prof.s });
  assert.equal(end.s.outcome, 'not_fit');
  assert.equal(end.s.answers.pool.consent, true);
  assert.match(end.last.text_en, /Your details are saved/);
});

test('an agency with only security jobs: "other than security?" says so and offers them, it never asks for other numbers', () => {
  const secOnly = { ...CTX, jobs: CTX.jobs.filter((j) => familyOf(j.role_key) === 'security') };
  const { s, last } = play(['हिंदी', 'तनीषा', 'वाकड', 'सिक्योरिटी', 'सिक्योरिटी के अलावा कोई जॉब है?'], { ctx: secOnly });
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

test('job list: "कोई नहीं" / "none of these" goes to the general profile, never to a job', () => {
  for (const [lang, none] of [['hi', 'इनमें से कोई नहीं'], ['hi', 'नहीं'], ['en', 'none of these']]) {
    const { s } = play(lang === 'en' ? ['English', 'Tanisha', 'Kharadi', 'security'] : TO_LIST, { lang });
    assert.equal(s.step, 'pick', `${none}: at the list`);
    const r = play([none], { from: s, lang });
    assert.equal(r.s.jobId, null, none);
    assert.equal(r.s.general, true, none);
    assert.equal(r.s.step, 'g_exp', `${none}: the kind of work is already known`);
  }
});

test('job list: an answer not understood twice notes their details, it never picks the first job for them', () => {
  const { s } = play(TO_LIST);
  const r = play(['हम्म', 'अच्छा'], { from: s });
  assert.equal(r.s.jobId, null);
  assert.equal(r.s.general, true);
});

test('general profile: each question is asked at most twice, then the call moves on (no loops)', () => {
  const ctx = { ...CTX, jobs: [] };
  const { s } = play(['हिंदी', 'रमेश', 'वाकड', 'सिक्योरिटी'], { ctx });
  assert.equal(s.step, 'g_exp');
  const toAge = play(['पाँच साल गार्ड', 'हाँ'], { from: s, ctx }).s;
  assert.equal(toAge.step, 'g_age');
  const once = play(['पता नहीं'], { from: toAge, ctx });
  assert.equal(once.s.step, 'g_age', 'one simpler retry');
  const twice = play(['पता नहीं'], { from: once.s, ctx });
  assert.equal(twice.s.step, 'g_pay', 'then it moves on');
  assert.equal(twice.s.answers.age.skipped, true);
});

test('general profile: the worker record gets the work wanted, experience, Aadhaar, age, pay and start day', async () => {
  const { recordWorker, workerByPhone } = await import('../network.js');
  const store = await import('../db.js');
  const ctx = { ...CTX, jobs: [] };
  const { s } = play(['हिंदी', 'महेश', 'वाकड', 'ड्राइवर का काम', 'चार साल टेम्पो चलाया', 'हाँ', '32', '18000', 'सोमवार से', 'हाँ'], { ctx });
  assert.equal(s.done, true);
  const id = 'gen-test-1';
  store.insertCandidate({ id, name: 'महेश', phone: '9000012345', lang: 'hi', job_id: '', status: 'not_fit', applied_at: 1, state: s, channel: 'inbound_call', agency_id: 'quickstaff' });
  const w = recordWorker(id);
  assert.equal(w.experience_years, 4);
  assert.equal(w.aadhaar, true);
  assert.equal(w.age, 32);
  assert.equal(w.expected_pay, 18000);
  assert.ok(w.join_key);
  assert.equal(w.consent, true);
  assert.match(w.wanted_work, /ड्राइवर/);
  assert.match(w.work_history, /टेम्पो/);
  assert.equal(workerByPhone('9000012345').id, w.id);
});
