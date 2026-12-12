// Confirm calls: Kaamyab calls a worker the agency ticked to check they applied and are still free.
// The engine (engine/confirm.js) decides the outcome; confirm-calls.js writes it to the records.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../db.js';
import * as net from '../network.js';
import * as agency from '../agency.js';
import * as cf from '../confirm-calls.js';
import { createConfirm, respond, start, resultOf } from '../engine/confirm.js';
import { seedIfEmpty } from '../seed.js';

await seedIfEmpty({ quiet: true });

const fresh = (lang = 'hi') => start(createConfirm({ lang, name: 'Ramesh', agency: 'QuickStaff', role: 'Security guard', area: 'Hinjewadi' })).state;
const say = (s, ...answers) => {
  for (const a of answers) s = respond(s, typeof a === 'string' ? { text: a, confidence: 0.9 } : a).state;
  return s;
};

// ---------------------------------------------------------------- engine

test('engine: greeting names the agency, says the call is recorded and that Kaamyab never asks for money', () => {
  const { messages } = start(createConfirm({ lang: 'en', name: 'Ramesh', agency: 'QuickStaff', role: 'Security guard', area: 'Hinjewadi' }));
  const all = messages.map((m) => m.text).join(' ');
  assert.match(all, /QuickStaff/);
  assert.match(all, /recorded/);
  assert.match(all, /never asks you for money/);
  assert.match(all, /Security guard job in Hinjewadi/);
});

test('engine: applied yes, available yes, a day -> confirmed with that day', () => {
  const s = say(fresh(), 'haan', 'haan chahiye', 'kal se');
  assert.equal(s.done, true);
  assert.equal(s.outcome, 'confirmed');
  assert.deepEqual(resultOf(s), { outcome: 'confirmed', applied: true, available: true, join: 'tomorrow', keepCalling: null });
});

test('engine: Marathi yes, no day said twice -> still confirmed, day unknown', () => {
  const s = say(fresh('mr'), 'होय', 'हो', 'माहीत नाही', 'बघू');
  assert.equal(s.outcome, 'confirmed');
  assert.equal(resultOf(s).join, null);
});

test('engine: never applied -> not_applied, nothing else asked', () => {
  const r = respond(fresh('en'), { text: 'no I did not', confidence: 0.9 });
  assert.equal(r.state.outcome, 'not_applied');
  assert.equal(r.messages.length, 1);
  assert.equal(resultOf(r.state).available, null);
});

test('engine: not available, may call later -> not_available, keepCalling yes', () => {
  const s = say(fresh(), 'haan', 'nahi, ab nahi chahiye', 'haan');
  assert.equal(s.outcome, 'not_available');
  assert.equal(resultOf(s).keepCalling, true);
});

test('engine: not available, do not call -> keepCalling no', () => {
  const s = say(fresh('en'), 'yes', 'no', 'no');
  assert.equal(s.outcome, 'not_available');
  assert.equal(resultOf(s).keepCalling, false);
});

test('engine: a "no" is never read as a yes', () => {
  const s = say(fresh(), 'haan', 'nahi');
  assert.equal(s.answers.available.value, false);
  assert.equal(s.step, 'later');
});

test('engine: "no" to when can you start -> not available after all', () => {
  const s = say(fresh('en'), 'yes', 'yes', 'no', 'yes');
  assert.equal(s.outcome, 'not_available');
  assert.equal(s.answers.available.value, false);
});

test('engine: unclear twice -> unclear; one miss gets a simpler question', () => {
  const r1 = respond(fresh('en'), { text: 'hmm the weather', confidence: 0.9 });
  assert.equal(r1.state.done, false);
  assert.match(r1.messages.map((m) => m.text).join(' '), /Did you call about the Security guard job/);
  const r2 = respond(r1.state, { text: 'blue', confidence: 0.9 });
  assert.equal(r2.state.outcome, 'unclear');
});

test('engine: silence twice -> unclear', () => {
  assert.equal(say(fresh(), { silence: true }, { silence: true }).outcome, 'unclear');
});

test('engine: low confidence is asked again, not guessed', () => {
  const r = respond(fresh(), { text: 'haan', confidence: 0.3 });
  assert.equal(r.state.done, false);
  assert.equal(r.state.step, 'applied');
});

test('engine: "talk to a person" ends the call at any step', () => {
  assert.equal(say(fresh(), 'haan', 'insaan se baat karni hai').outcome, 'human');
  assert.equal(say(fresh('en'), { action: 'human' }).outcome, 'human');
});

test('engine: "repeat" repeats the question without using a try', () => {
  const r = respond(fresh('en'), { text: 'repeat', confidence: 0.9 });
  assert.equal(r.state.tries, 0);
  assert.match(r.messages[0].text, /You applied for/);
});

test('engine: pure, the input state is not changed', () => {
  const s0 = fresh();
  const copy = JSON.parse(JSON.stringify(s0));
  respond(s0, { text: 'haan', confidence: 0.9 });
  assert.deepEqual(s0, copy);
});

// ---------------------------------------------------------------- records

const jobId = 'job-214';
const pick = (n = 1) => store.listCandidatesForJob(jobId).filter((c) => c.phone && !['calling', 'on_call'].includes(c.status) && net.workerByPhone(c.phone)?.status !== 'placed').slice(0, n);

test('createCalls: one browser call per ticked worker when no phone line; skips other jobs and duplicates', () => {
  const [a, b] = pick(2);
  const out = cf.createCalls('quickstaff', jobId, [a.id, b.id, 'nope']);
  assert.equal(out.created.length, 2);
  assert.ok(out.created.every((c) => c.mode === 'browser' && c.status === 'queued'));
  assert.deepEqual(out.skipped.map((s) => s.reason), ['not_this_job']);
  // A second tick while the first is still waiting does not make another call.
  assert.equal(cf.createCalls('quickstaff', jobId, [a.id]).skipped[0].reason, 'in_progress');
  assert.equal(store.getCandidate(a.id).availability.status, 'calling');
});

test('createCalls: phone mode only where canPhone says so', () => {
  const [, , c] = pick(3);
  const out = cf.createCalls('quickstaff', jobId, [c.id], { canPhone: () => true });
  assert.equal(out.created[0].mode, 'phone');
});

test('createCalls: another agency cannot call for this job', () => {
  assert.throws(() => cf.createCalls('sakhi', jobId, [pick(1)[0].id]), /Job not found/);
});

test('a confirmed call updates the call, the application and the worker', () => {
  const list = cf.listForJob('quickstaff', jobId).filter((c) => c.status === 'queued' && c.mode === 'browser');
  const call = list[0];
  const t0 = Date.now();
  cf.startCall(call.id, { now: t0 });
  cf.turn(call.id, { text: 'haan' }, t0 + 1000);
  cf.turn(call.id, { text: 'haan' }, t0 + 2000);
  const end = cf.turn(call.id, { text: 'parso se' }, t0 + 3000);
  assert.equal(end.done, true);
  assert.equal(end.call.status, 'confirmed');
  const c = store.getCandidate(call.candidateId);
  assert.equal(c.availability.status, 'confirmed');
  assert.equal(c.availability.join, 'dayafter');
  const w = net.workerByPhone(c.phone);
  assert.equal(w.join_key, 'dayafter');
  assert.equal(w.last_active_at, t0 + 3000);
  // Shown on the job's Applications page.
  const rows = Object.values(agency.candidatesForJob('quickstaff', jobId).tabs).flat();
  assert.equal(rows.find((r) => r.id === c.id).availability.status, 'confirmed');
});

test('"do not call me" sets the worker not_looking and withdraws consent', () => {
  const call = cf.listForJob('quickstaff', jobId).find((c) => c.status === 'queued' && c.mode === 'browser');
  cf.startCall(call.id);
  cf.turn(call.id, { text: 'haan' });
  cf.turn(call.id, { text: 'nahi' });
  const end = cf.turn(call.id, { text: 'nahi' });
  assert.equal(end.call.status, 'not_available');
  const w = net.workerByPhone(store.getCandidate(call.candidateId).phone);
  assert.equal(w.status, 'not_looking');
  assert.equal(w.consent, false);
});

test('webhook: a phone call that never connected is no_answer and can be called again', () => {
  const call = cf.listForJob('quickstaff', jobId).find((c) => c.mode === 'phone');
  const fake = async () => 'att-1';
  return cf.dial(call.id, fake, { publicUrl: 'https://x', webhookToken: () => 't' }).then((d) => {
    assert.equal(d.status, 'dialing');
    const after = cf.endFromWebhook(call.id, { status: 'no_answer', duration: 0 });
    assert.equal(after.status, 'no_answer');
    assert.equal(store.getCandidate(call.candidateId).availability.status, 'no_answer');
    assert.equal(cf.requeue('quickstaff', call.id).status, 'queued');
  });
});

test('webhook: the line dropped mid-call -> the answers so far decide (unclear)', () => {
  const call = cf.listForJob('quickstaff', jobId).find((c) => c.mode === 'phone');
  cf.startCall(call.id, { interactionId: 'int-9' });
  cf.turn(call.id, { said: 'haan' });
  const after = cf.endFromWebhook(call.id, { status: 'connected', duration: 40, interaction_transcript: [{ role: 'user', en_text: 'yes' }] });
  assert.equal(after.status, 'unclear');
  assert.equal(after.transcript.length, 1);
});

test('a dialing call with no webhook for 10 minutes becomes no_answer', () => {
  const c = pick(20).find((x) => !store.getCandidate(x.id).availability);
  const t0 = Date.now() - 20 * 60000;
  const { created } = cf.createCalls('quickstaff', jobId, [c.id], { canPhone: () => true, now: t0 });
  return cf.dial(created[0].id, async () => 'att-2', { publicUrl: 'https://x', webhookToken: () => 't', now: t0 }).then(() => {
    assert.ok(cf.expireStale() >= 1);
    assert.equal(cf.getCall(created[0].id).status, 'no_answer');
  });
});

test('a worker placed in a job is never called', () => {
  const c = pick(1)[0];
  const w = net.workerByPhone(c.phone);
  net.updateWorker(w.id, { status: 'placed' });
  assert.equal(cf.createCalls('quickstaff', jobId, [c.id]).skipped[0]?.reason, 'placed');
  net.updateWorker(w.id, { status: 'available' });
});

test('engine: "I don\'t know" when to start is not a "no"', () => {
  const s = say(fresh(), 'haan', 'haan', 'pata nahi');
  assert.equal(s.done, false);
  assert.equal(s.step, 'join');
  assert.equal(say(s, 'pata nahi').outcome, 'confirmed');
});

test('a lead call Sarvam refuses shows why on Calls to past callers, not "calling"', async () => {
  const { markDialFailed } = await import('../voice-line.js');
  const job = 'job-214';
  const { own, network } = net.softLeads('quickstaff', job);
  const lead = [...own, ...network][0];
  assert.ok(lead, 'a lead to call');
  const [lr] = net.requestLeads('quickstaff', job, [lead.id]);
  markDialFailed(lr.candidate_id, Object.assign(new Error('Sarvam outbound call failed (401): (401) Unauthorized'), { status: 502 }));
  const row = net.leadRequestsForJob('quickstaff', job).find((x) => x.id === lr.id);
  assert.equal(row.status, 'calling');
  assert.deepEqual([row.dial.status, row.dial.reason], ['failed', 'key']);
  assert.ok(agency.candidatesForJob('quickstaff', job).leadCalls >= 1);
});

test('Call now after the demo was opened: the half-done lead call starts over so the phone can ring', async () => {
  const { keyShape } = await import('../providers/sarvam-phone.js');
  assert.match(keyShape('sk_samvaad_abcdefgh_xyz'), /Voice Agents key/);
  assert.match(keyShape('sk_abc123'), /model API key/);
  const job = 'job-214';
  const { own, network } = net.softLeads('quickstaff', job);
  const lead = [...own, ...network].find((x) => true);
  assert.ok(lead, 'a lead to call');
  const [lr] = net.requestLeads('quickstaff', job, [lead.id]);
  const c = store.getCandidate(lr.candidate_id);
  store.updateCandidate(c.id, { status: 'on_call', state: { ...c.state, step: 'lang' } });
  assert.equal(net.resetLeadCall(lr.id), true);
  assert.equal(store.getCandidate(c.id).status, 'calling');
  assert.equal(net.resetLeadCall(lr.id), false); // fresh already: nothing to reset
});

test('a phone setting pasted with its name ("SARVAM_VA_WORKSPACE_ID=...") or quotes still works', async () => {
  const { config } = await import('../providers/sarvam-phone.js');
  const keep = { ws: process.env.SARVAM_VA_WORKSPACE_ID, org: process.env.SARVAM_VA_ORG_ID };
  process.env.SARVAM_VA_WORKSPACE_ID = 'SARVAM_VA_WORKSPACE_ID=01a2-ws';
  process.env.SARVAM_VA_ORG_ID = ' "01a2-org" ';
  try {
    assert.equal(config().workspaceId, '01a2-ws');
    assert.equal(config().orgId, '01a2-org');
  } finally {
    for (const [k, v] of [['SARVAM_VA_WORKSPACE_ID', keep.ws], ['SARVAM_VA_ORG_ID', keep.org]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

// ---------------------------------------------------------------- lead availability call

const freshLead = (lang = 'hi') => start(createConfirm({ kind: 'lead', lang, name: 'Ramesh', agency: 'QuickStaff', role: 'Security guard', area: 'Wakad', pay: '16,500 रुपये महीना' })).state;

test('lead call: greets once, says Kaamyab never asks for money, asks "still looking for work?"', () => {
  const r = start(createConfirm({ kind: 'lead', lang: 'en', name: 'Ramesh', agency: 'QuickStaff', role: 'Security guard', area: 'Wakad', pay: '16,500 rupees a month' }));
  const said = r.messages.map((m) => m.text).join(' ');
  assert.match(said, /never asks you for money/);
  assert.match(said, /still looking for work\?$/);
  assert.equal(said.split('I am Riya').length, 2, 'the greeting is said once');
});

test('lead call: looking yes, wants this job, a day -> confirmed with the day', () => {
  const s = say(freshLead(), 'हाँ', 'हाँ, चाहिए', 'कल से');
  assert.equal(s.outcome, 'confirmed');
  assert.equal(resultOf(s).join, 'tomorrow');
  assert.equal(resultOf(s).looking, true);
});

test('lead call: not looking -> not_available, ends at once (no more questions)', () => {
  const r = respond(freshLead(), { text: 'नहीं, अभी काम लग गया है', confidence: 0.9 });
  assert.equal(r.state.outcome, 'not_available');
  assert.equal(r.state.done, true);
  assert.equal(r.messages.length, 1);
});

test('lead call: looking but not this job -> available (for other jobs)', () => {
  assert.equal(say(freshLead(), 'हाँ', 'नहीं').outcome, 'available');
});

test('lead call: an unclear answer is asked once more in simpler words, then the call ends (no loop)', () => {
  const s1 = respond(freshLead(), { text: 'हम्म', confidence: 0.9 });
  assert.equal(s1.state.done, false);
  assert.match(s1.messages.map((m) => m.text).join(' '), /हाँ या नहीं/);
  const s2 = respond(s1.state, { text: 'हम्म', confidence: 0.9 });
  assert.equal(s2.state.done, true);
  assert.equal(s2.state.outcome, 'unclear');
});

/** A lead request for job 214 with its availability call, run as on the phone. */
function leadCall(answers) {
  // The first open job that still has a network worker nobody called.
  let job = null;
  let lead = null;
  for (const j of ['job-214', 'job-215', 'job-216', 'job-217', 'job-218', 'job-220', 'job-221']) {
    const { network } = net.softLeads('quickstaff', j);
    lead = network.find((x) => !net.leadRequestsForJob('quickstaff', j).some((l) => l.name === x.name));
    if (lead) { job = j; break; }
  }
  assert.ok(lead, 'a lead to call');
  const [lr] = net.requestLeads('quickstaff', job, [lead.id]);
  const call = cf.createLeadCall('quickstaff', lr.id);
  assert.equal(call.mode, 'browser');
  cf.startCall(call.id);
  let r;
  for (const a of answers) r = cf.turn(call.id, { text: a });
  return { job, lr: net.getLeadRequest(lr.id), worker: net.getWorker(lead.id), candidate: store.getCandidate(lr.candidate_id), r };
}

test('lead call -> yes: the lead is accepted (number unlocks), the worker is marked available with the date', () => {
  const { job, lr, worker, candidate, r } = leadCall(['हाँ', 'हाँ', 'सोमवार से']);
  assert.equal(r.done, true);
  assert.equal(lr.status, 'accepted');
  assert.equal(worker.availability.status, 'available');
  assert.ok(worker.availability.at > 0);
  assert.equal(candidate.status, 'review');
  const row = net.leadRequestsForJob('quickstaff', job).find((x) => x.id === lr.id);
  assert.ok(row.phone, 'number unlocked');
  assert.equal(row.checked.status, 'available');
});

test('lead call -> not looking: the worker is not_available, out of soft leads, with the date checked', () => {
  const { job, lr, worker } = leadCall(['नहीं']);
  assert.equal(lr.status, 'declined');
  assert.equal(worker.status, 'not_looking');
  assert.equal(worker.availability.status, 'not_available');
  const { own, network } = net.softLeads('quickstaff', job);
  assert.ok(![...own, ...network].some((x) => x.id === worker.id));
});

test('lead call: names the agency, and reads the shop\'s timing and start day after the pay', async () => {
  const { leadTerms } = await import('../confirm-calls.js');
  const { createConfirm: make, start: begin } = await import('../engine/confirm.js');
  const job = { shift_type: 'day', shift_start: '09:00', shift_end: '18:00', needed: 'today' };
  assert.match(leadTerms(job, 'en'), /^, .*9.*6.*\. Needed from today$/i);
  assert.match(leadTerms(job, 'hi'), /। आज से चाहिए$/);
  const s = make({ kind: 'lead', lang: 'en', name: 'Rahul', agency: 'Cafe Kesar', role: 'Waiter', area: 'Koregaon Park', pay: '15,000 rupees a month', terms: leadTerms(job, 'en') });
  const greet = begin(s).messages.map((m) => m.text).join(' ');
  assert.match(greet, /calling from Kaamyab for Cafe Kesar/);
  assert.match(greet, /not a single rupee/);
});
