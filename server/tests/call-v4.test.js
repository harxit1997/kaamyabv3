// The shorter call from the agency owner's feedback: a read-back that never loops, "preferred"
// requirements, short-term dates, reading and police checks, and answers about days off and PF.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedIfEmpty } from '../seed.js';
import { createJob, ctxFor } from '../service.js';
import { createState, respond, start, evaluateMustHaves } from '../engine/interview.js';
import { fitScore } from '../engine/scores.js';
import { jobVars } from '../engine/i18n.js';

await seedIfEmpty({ quiet: true });

const BASE = ctxFor('', 'quickstaff');

/** A context with only these jobs open, so the job list is predictable. */
function ctxWith(jobs) {
  return { ...BASE, jobs: jobs.map((j) => ({ status: 'open', languages: ['hi', 'mr', 'en'], slots: ['mon 11:00', 'tue 11:00'], questions: [], work_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], age_min: 18, max_km: 12, ...j })) };
}

function play(answers, ctx, lang = 'mr') {
  let s = start(createState({ job: null, lang, flow: 'line' }), ctx).state;
  const said = [];
  for (const a of answers) {
    const r = respond(s, { text: a, confidence: 0.9, at: 1000 }, ctx);
    s = r.state;
    said.push(...r.messages);
  }
  return { s, said, last: said[said.length - 1] };
}

const SUPERVISOR = { id: 'sup', number: '217', role_key: 'security_supervisor', area_key: 'baner', shift_type: 'day', shift_start: '09:00', shift_end: '21:00', pay: 22000, pf: true, days_month: 26, must_haves: { distance: true, shift: true, aadhaar: true, age: true }, age_min: 25, age_max: 50 };

// The demo call: Sachin said Hinjewadi, the read-back said another area, and correcting it
// started a loop. Now the corrected area is taken from the same answer and the call moves on.
const TO_READBACK = ['मराठी', 'सचिन', 'हडपसर', 'सिक्युरिटी', 'हो', 'हो', 'हो', 'बत्तीस'];

test('read-back: "no, I live in Hinjewadi" fixes the area, repeats only that, and moves on', () => {
  const ctx = ctxWith([SUPERVISOR]);
  const before = play(TO_READBACK, ctx);
  assert.equal(before.s.step, 'readback');
  assert.equal(before.s.answers.age.value, 32);
  const r = respond(before.s, { text: 'नाही, मी हिंजवडीमध्ये राहतो', confidence: 0.9, at: 1000 }, ctx);
  assert.equal(r.state.answers.area.key, 'hinjewadi');
  assert.equal(r.state.answers.age.value, 32, 'the age is not touched by an area correction');
  assert.notEqual(r.state.step, 'readback', 'no second full read-back');
  assert.match(r.messages.map((m) => m.text).join(' '), /^ठीक आहे, तुम्ही हिंजवडी मध्ये राहता\./);
});

test('read-back: a second "no" goes to the agency to check instead of looping', () => {
  const ctx = ctxWith([SUPERVISOR]);
  let { s } = play([...TO_READBACK, 'नाही, वय चुकीचं आहे'], ctx);
  assert.equal(s.step, 'age', 'asks the age again');
  ({ s } = (() => { const r = respond(s, { text: 'बत्तीस', confidence: 0.9, at: 1000 }, ctx); return { s: r.state, m: r.messages }; })());
  assert.equal(s.step, 'readback');
  assert.equal(s.readbackOnly, 'age', 'reads back only the age');
  const r = respond(s, { text: 'नाही', confidence: 0.9, at: 1000 }, ctx);
  assert.notEqual(r.state.step, 'readback');
  assert.notEqual(r.state.step, 'correct');
  assert.ok(r.state.review.includes('Read-back not confirmed'));
});

test('a "preferred" requirement asks the question but a no does not fail the caller', () => {
  const job = { ...SUPERVISOR, must_haves: { ...SUPERVISOR.must_haves, aadhaar: 'preferred' } };
  const ctx = ctxWith([job]);
  const { s } = play(['मराठी', 'सचिन', 'बाणेर', 'सिक्युरिटी', 'हो', 'हो', 'नाही', 'बत्तीस', 'हो'], ctx);
  assert.deepEqual(s.failed, []);
  const { missedPreferred } = evaluateMustHaves(structuredClone(s), job);
  assert.deepEqual(missedPreferred, ['aadhaar']);
  const fit = fitScore(s, job);
  assert.equal(fit.total, 3, 'fit counts the must-haves only');
  assert.equal(fit.pct, 100);
});

test('short-term job: the call asks about the dates, and a no is not fit', () => {
  const event = { id: 'ev', number: '301', role_key: 'bouncer', area_key: 'baner', shift_type: 'night', shift_start: '18:00', shift_end: '02:00', pay: 1200, pay_unit: 'day', duration: 'event', start_date: '2026-12-24', end_date: '2026-12-26', must_haves: { distance: true, shift: false, aadhaar: true, age: false } };
  const ctx = ctxWith([event]);
  let { s, last } = play(['हिंदी', 'राजू', 'बाणेर', 'बाउंसर', 'हाँ'], ctx, 'hi');
  assert.equal(s.step, 'dates');
  assert.match(last.text, /24 दिसंबर से 26 दिसंबर तक/);
  const r = respond(s, { text: 'नहीं', confidence: 0.9, at: 1000 }, ctx);
  s = r.state;
  const r2 = respond(s, { text: 'हाँ', confidence: 0.9, at: 1000 }, ctx);
  const r3 = respond(r2.state, { text: 'हाँ', confidence: 0.9, at: 1000 }, ctx);
  assert.deepEqual(r3.state.failed, ['dates']);
});

test('pay is read per day for daily-wage jobs, with days off and PF in the terms', () => {
  const v = jobVars({ role_key: 'bouncer', area_key: 'baner', pay: 1200, pay_unit: 'day', slots: [], shift_type: 'night', shift_start: '18:00', shift_end: '02:00' }, 'en');
  assert.equal(v.payText, '1,200 rupees a day');
  const society = jobVars({ ...SUPERVISOR, slots: [], weekly_off: false, pf: false, site_type: 'society' }, 'en');
  assert.equal(society.offText, ', no weekly off');
  assert.equal(society.pfText, ', no PF');
});

test('"how many days off?" is answered from the job, not with the timing', () => {
  const job = { ...SUPERVISOR, weekly_off: false, site_type: 'society' };
  const ctx = ctxWith([job]);
  const { s } = play(['मराठी', 'सचिन', 'बाणेर', 'सिक्युरिटी', 'हो', 'हो', 'हो', 'बत्तीस', 'हो'], ctx);
  assert.equal(s.step, 'pay');
  // As the model reads it in LLM mode: a job question about days off (it used to come back as "shift").
  const turn = { intent: 'JOB_QUESTION', topic: 'weekly_off', slots: {} };
  const r = respond(s, { text: 'महिन्यात किती सुट्ट्या आहेत?', confidence: 0.9, at: 1000, turn }, ctx);
  assert.match(r.messages.map((m) => m.text_en).join(' '), /no weekly off/);
});

test('a new job keeps the site type, duration, dates, pay per day and must or preferred', () => {
  const j = createJob({ role_key: 'bouncer', area_key: 'baner', languages: ['hi'], slots: ['mon 11:00'], pay: 1200, pay_unit: 'day', duration: 'event', start_date: '2026-12-24', end_date: '2026-12-25', site_type: 'company', weekly_off: true, esic: true, room: false, must_haves: { aadhaar: 'preferred', police: true, read: 'must', shift: false } });
  assert.equal(j.duration, 'event');
  assert.equal(j.start_date, '2026-12-24');
  assert.equal(j.pay_unit, 'day');
  assert.equal(j.site_type, 'company');
  assert.equal(j.weekly_off, true);
  assert.deepEqual(j.must_haves, { distance: true, shift: false, aadhaar: 'preferred', age: true, read: true, police: true });
  assert.throws(() => createJob({ role_key: 'bouncer', area_key: 'baner', languages: ['hi'], slots: ['mon 11:00'], duration: 'temporary' }), /dates/);
});

test('a new job with no upper age ("18 to any") accepts a 32-year-old', () => {
  const base = { role_key: 'security_guard', area_key: 'wakad', languages: ['hi'], slots: ['mon 11:00'], pay: 16000 };
  const j = createJob({ ...base, age_min: 18, age_max: null });
  assert.equal(j.age_max, null, 'null stays "no upper age", never 18');
  assert.equal(createJob({ ...base, age_min: 18, age_max: '' }).age_max, null);
  assert.equal(createJob({ ...base, age_min: 18 }).age_max, null);
  assert.equal(createJob({ ...base, age_min: 21, age_max: 45 }).age_max, 45);
  const r = evaluateMustHaves({ ...createState({ job: j, lang: 'hi' }), answers: { area: { key: 'wakad' }, shift: true, aadhaar: true, age: { value: 32, adult: true } } }, j);
  assert.equal(r.evidence.age.pass, true, 'a 32-year-old meets "18 or more"');
});
