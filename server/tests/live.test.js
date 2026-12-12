// Live engine log: every call reports what the engine did, turn by turn, for the agency's Live engine
// page. The log only reports; the scores in it come from the same code as the scorecard.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../db.js';
import * as net from '../network.js';
import * as cf from '../confirm-calls.js';
import * as live from '../live.js';
import { seedIfEmpty } from '../seed.js';
import { answerCall, ctxFor, sessionView, startLineCall, submitTurn } from '../service.js';
import { createState } from '../engine/interview.js';
import { endEvents, turnEvents } from '../engine/trace.js';

await seedIfEmpty({ quiet: true });

const eventsOf = (id) => live.recent('quickstaff').filter((e) => e.call.id === id);
const types = (id) => eventsOf(id).map((e) => e.type);

async function lineCall(answers, opts = {}) {
  const id = startLineCall({ agencyId: 'quickstaff', phone: '9876543210' });
  answerCall(id);
  for (const text of answers) {
    if (sessionView(id).done) break;
    await submitTurn(id, { text, confidence: 0.95 }, opts);
  }
  return id;
}

test('trace: a turn that names the area and picks a job reports the area, the job and the distance check', () => {
  const ctx = ctxFor(null, 'quickstaff');
  const job = ctx.jobs.find((j) => j.id === 'job-217');
  const prev = { ...createState({ job: null, lang: 'hi', flow: 'line' }), step: 'pick', picks: [job.id] };
  prev.answers = { ...prev.answers, area: { key: 'hadapsar', near: null, text: 'हडपसर' } };
  const next = structuredClone(prev);
  next.jobId = job.id;
  next.step = 'shift';
  const ev = turnEvents(prev, next, ctx);
  const picked = ev.find((e) => e.type === 'job_picked');
  assert.equal(picked.data.job.number, job.number);
  assert.equal(picked.data.job.role.hi.length > 0, true);
  const dist = ev.find((e) => e.type === 'must' && e.data.key === 'distance');
  assert.equal(dist.data.pass, false, 'Hadapsar is too far from Baner');
  assert.ok(dist.data.km > dist.data.max);
  assert.equal(ev.filter((e) => e.type === 'area').length, 0, 'the area did not change this turn');
});

test('trace: a must-have is reported once, on the turn it was decided', () => {
  const ctx = ctxFor(null, 'quickstaff');
  const job = ctx.jobs.find((j) => j.id === 'job-217');
  const base = { ...createState({ job, lang: 'hi' }), step: 'aadhaar' };
  const yes = structuredClone(base);
  yes.answers.aadhaar = { has: true, text: 'हाँ' };
  yes.step = 'age';
  assert.deepEqual(turnEvents(base, yes, ctx).filter((e) => e.type === 'must').map((e) => [e.data.key, e.data.pass]), [['aadhaar', true]]);
  const again = structuredClone(yes);
  again.step = 'readback';
  assert.equal(turnEvents(yes, again, ctx).filter((e) => e.type === 'must').length, 0);
});

test('a hiring-line call streams: call start, jobs loaded, what was heard, what the rules understood, the engine decisions, the reply and the code-computed scores', async () => {
  const id = await lineCall(['हिंदी', 'राहुल', 'हडपसर', 'सिक्योरिटी गार्ड', 'पहला', 'हाँ', 'हाँ', '25', 'हाँ', 'नहीं', 'नहीं', 'हाँ', 'नहीं']);
  assert.ok(sessionView(id).done);
  const t = types(id);
  for (const k of ['call_start', 'jobs_loaded', 'said', 'heard', 'rule', 'lang', 'area', 'jobs_matched', 'job_picked', 'must', 'fit', 'intent', 'outcome', 'profile_saved']) assert.ok(t.includes(k), `has ${k}`);
  assert.ok(t.indexOf('call_start') < t.indexOf('heard') && t.indexOf('heard') < t.indexOf('fit'), 'in call order');
  // The phone is masked; the scores are the ones saved on the scorecard.
  const ev = eventsOf(id);
  assert.ok(ev.every((e) => !String(e.call.phone).includes('98765')));
  assert.match(ev[0].call.phone, /210$/);
  const sc = store.getCandidate(id).scorecard;
  assert.equal(ev.find((e) => e.type === 'fit').data.pct, sc.fit.pct);
  assert.equal(ev.find((e) => e.type === 'intent').data.pct, sc.intent.pct);
  assert.equal(ev.find((e) => e.type === 'jobs_loaded').data.open > 0, true);
});

test('LLM mode: a model failure is logged as a fallback to the rules, and a model answer as what it proposed', async () => {
  const failing = async () => ({ ok: false, reason: 'timeout', ms: 4000 });
  const id1 = await lineCall(['हिंदी', 'राहुल', 'हडपसर', 'सिक्योरिटी गार्ड', 'पहला', 'हाँ'], { converse: failing });
  const fb = eventsOf(id1).find((e) => e.type === 'fallback');
  assert.equal(fb.data.reason, 'timeout');
  // The rules still took the answer.
  assert.ok(eventsOf(id1).some((e) => e.type === 'must' && e.data.key === 'shift' && e.data.pass === true));

  const model = async () => ({ ok: true, ms: 900, data: { intent: 'ANSWER', slots: [{ name: 'shift_ok', value: 'yes', confidence: 0.95, evidence: 'हाँ चलेगा' }, { name: 'age', value: 200, confidence: 0.9, evidence: 'हाँ चलेगा' }], reply_text: '' } });
  const id2 = await lineCall(['हिंदी', 'राहुल', 'हडपसर', 'सिक्योरिटी गार्ड', 'पहला', 'हाँ चलेगा'], { converse: model });
  const ai = eventsOf(id2).find((e) => e.type === 'ai');
  assert.equal(ai.data.intent, 'ANSWER');
  assert.equal(ai.data.slots.shift_ok, true);
  assert.ok(ai.data.rejected.some((r) => r.slot === 'age'), 'a slot without evidence is shown as rejected');
});

test('end events carry the fit and intent from the scorecard, and the outcome', () => {
  const sc = { fit: { pct: 75, met: 3, total: 4, items: [{ key: 'distance', pass: false, preferred: false }] }, intent: { pct: 50, met: 3, total: 6, signals: [{ key: 'wants_job', met: true, why: 'x' }] } };
  const ev = endEvents(sc, { outcome: 'not_fit', endReason: 'not_fit', slot: null });
  assert.deepEqual(ev.map((e) => e.type), ['fit', 'intent', 'outcome']);
  assert.equal(ev[0].data.pct, 75);
  assert.equal(ev[2].data.outcome, 'not_fit');
});

test('a Kaamyab lead call logs the answers and, on a yes, that the number unlocks for ₹499', () => {
  let job = null;
  let lead = null;
  for (const j of ['job-214', 'job-215', 'job-216', 'job-217', 'job-218', 'job-220', 'job-221']) {
    const { network } = net.softLeads('quickstaff', j);
    lead = network.find((x) => !net.leadRequestsForJob('quickstaff', j).some((l) => l.name === x.name));
    if (lead) { job = j; break; }
  }
  assert.ok(lead);
  const [lr] = net.requestLeads('quickstaff', job, [lead.id]);
  const call = cf.createLeadCall('quickstaff', lr.id);
  cf.startCall(call.id);
  for (const a of ['हाँ', 'हाँ', 'सोमवार से']) cf.turn(call.id, { text: a });
  const ev = live.recent('quickstaff').filter((e) => e.call.id === call.id);
  assert.equal(ev[0].type, 'call_start');
  assert.equal(ev[0].call.kind, 'lead');
  assert.ok(ev.some((e) => e.type === 'lead_answer'));
  const res = ev.find((e) => e.type === 'lead_result');
  assert.equal(res.data.unlocked, true);
  assert.equal(res.data.fee, 499);
});

test('old events (seed data replays) stay out of the live log; a phone is masked to its last 3 digits', () => {
  assert.equal(live.emit('quickstaff', { id: 'x' }, 'heard', {}, Date.now() - 3600_000), null);
  assert.equal(live.maskPhone('9876543210'), '•••••••210');
  assert.equal(live.maskPhone(''), '');
});

test('live: a corrected area and a question not in the job record are reported as moments', async () => {
  const id = await lineCall(['हिंदी', 'रमेश', 'वाकड़', 'सिक्योरिटी गार्ड', 'पहला वाला', 'हाँ रात की ड्यूटी चलेगी', 'हाँ आधार है', 'छब्बीस',
    'मैं वाकड़ नहीं, हिंजेवाड़ी में रहता हूँ', 'दो साल', 'पंद्रह हज़ार', 'सोमवार से', 'हाँ', 'खाना मिलेगा क्या?']);
  const ev = eventsOf(id);
  const changed = ev.find((e) => e.type === 'changed');
  assert.equal(changed?.data.what, 'area');
  assert.equal(changed.data.from.en, 'Wakad');
  assert.equal(changed.data.to.en, 'Hinjewadi');
  assert.ok(ev.some((e) => e.type === 'question_flagged'), 'a question the job record cannot answer goes to the agency');
  assert.ok(store.getCandidate(id).state.answers.otherQuestions.includes('खाना मिलेगा क्या?'));
});
