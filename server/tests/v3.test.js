// v3 rules: the hiring-line call, terms read-back, consent, scores, worker profiles, soft leads,
// contact reveal, placements and the day-7 check-in. Each decision in CLAUDE.md has a test here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../db.js';
import * as net from '../network.js';
import * as agency from '../agency.js';
import { seedIfEmpty } from '../seed.js';
import { answerCall, startLineCall, submitTurn, ctxFor, sessionView } from '../service.js';
import { createState, respond, start } from '../engine/interview.js';
import { fitScore, intentScore } from '../engine/scores.js';

await seedIfEmpty({ quiet: true });

const D = 86400000;
let phoneN = 0;
const newPhone = () => `97000${String(++phoneN).padStart(5, '0')}`;

/** Plays a hiring-line call; returns the candidate. */
async function lineCall(answers, { lang = 'mr', phone = newPhone(), jobId = null, ref = null, now = Date.now() } = {}) {
  const id = startLineCall({ agencyId: 'quickstaff', lang, phone, jobId, ref, channel: 'inbound_call' }, now);
  answerCall(id, now);
  let t = now;
  for (const a of answers) {
    const v = await submitTurn(id, { text: a, confidence: 0.9, at: t += 5000 }, { now: t });
    if (v.done) break;
  }
  return store.getCandidate(id);
}

const GUARD_214 = ['मराठी', 'संतोष पवार', 'पिंपरी', 'सिक्युरिटी', '214', 'हो चालेल', 'हो आहे', 'चौतीस', 'हो बरोबर',
  'त्याला थांबवून सुपरवायझरला फोन करेन', 'दोन वर्षं सोसायटीत', 'सोळा हजार', 'सोमवारपासून', 'हो', 'नाही', 'हो', 'हो', 'WhatsApp ग्रुपवर', 'हो'];

// ------------------------------------------------------------------ the call

test('line call: the greeting gives the agent name, agency, recording and the no-money line', async () => {
  const id = startLineCall({ agencyId: 'quickstaff', lang: 'mr', phone: newPhone() });
  const v = answerCall(id);
  const first = v.turns[0];
  assert.match(first.text, /रिया/);
  assert.match(first.text, /QuickStaff/);
  assert.doesNotMatch(first.text, /रेकॉर्ड/, 'short, so the caller can cut in');
  // The recording and no-money line comes right after the language.
  const next = await submitTurn(id, { text: 'मराठी', confidence: 0.9 });
  assert.match(next.newMessages[0].text, /रेकॉर्ड/);
  assert.match(next.newMessages[0].text_en, /never asks for money, not a single rupee/);
});

test('line call: a caller who never says a job number lands on the right job', async () => {
  const c = await lineCall(['हिंदी', 'रवि कुमार', 'थेरगांव', 'सिक्योरिटी', 'पहला', 'हाँ', 'हाँ है', 'अट्ठाईस', 'हाँ', 'उसे रोकूँगा और सुपरवाइज़र को बताऊँगा', 'तीन साल मॉल में', 'सोलह हज़ार', 'कल से', 'हाँ', 'नहीं', 'हाँ', 'हाँ', 'पोस्टर पर देखा', 'हाँ']);
  assert.equal(c.job_id, 'job-214', 'Thergaon + security -> nearest guard job is 214 (Wakad)');
  assert.equal(c.status, 'fit');
  assert.equal(c.lang, 'hi');
});

test('line call: a spoken 3-digit job number goes straight to that job', async () => {
  const c = await lineCall(['मराठी', 'अमित', 'चाकण', '216 नंबर']);
  assert.equal(c.state.jobId, 'job-216');
  assert.equal(c.state.step, 'shift');
});

test('line call: "any job" is allowed, and the call starts in Hindi when no language is said', async () => {
  const id = startLineCall({ agencyId: 'quickstaff', phone: newPhone() });
  assert.equal(store.getCandidate(id).state.lang, 'hi', 'no language given: Hindi');
  const c = await lineCall(['हिंदी', 'अनिल', 'वाकड', 'कोई भी काम', 'दूसरा'], { lang: null });
  assert.equal(c.state.lang, 'hi');
  assert.ok(c.state.jobId, 'a job was picked');
  assert.equal(c.state.picks.length, 3, 'up to 3 jobs read out');
});

test('line call: the job link (job number in the link) skips "what work" and the list', async () => {
  const c = await lineCall(['मराठी', 'सुरेश', 'चाकण'], { jobId: 'job-216' });
  assert.equal(c.state.jobId, 'job-216');
  assert.equal(c.state.step, 'shift');
});

test('line call: no open job at all -> the general profile -> pool consent -> not fit, ends politely', () => {
  const ctx = { ...ctxFor('', 'quickstaff'), jobs: [] };
  let s = createState({ job: null, lang: 'en', flow: 'line' });
  s = start(s, ctx).state;
  for (const a of ['English', 'Ravi', 'Wakad', 'security']) s = respond(s, { text: a, confidence: 0.9 }, ctx).state;
  assert.equal(s.step, 'g_exp');
  for (const a of ['three years as a guard at a mall', 'yes', '30', '16000', 'Monday']) s = respond(s, { text: a, confidence: 0.9 }, ctx).state;
  assert.equal(s.step, 'pool');
  const r = respond(s, { text: 'yes', confidence: 0.9, at: 123 }, ctx);
  assert.equal(r.state.outcome, 'not_fit');
  assert.equal(r.state.answers.pool.consent, true);
  assert.equal(r.state.answers.pool.at, 123);
});

test('terms read-back: pay, shift, days and "no fee" are read word for word, and the yes is timestamped', async () => {
  const c = await lineCall(GUARD_214, { now: 1_800_000_000_000 });
  const turns = store.listTurns(c.id);
  const terms = turns.find((t) => t.step === 'terms' && t.speaker === 'bot');
  assert.match(terms.text_en, /pay is 16,500 rupees a month/);
  assert.match(terms.text_en, /8 PM to 8 AM|8 pm to 8 am|night/i);
  assert.match(terms.text_en, /26 days a month/);
  assert.match(terms.text_en, /no fee for this job/i);
  assert.equal(c.state.answers.terms.ok, true);
  assert.ok(c.state.answers.terms.at > 1_800_000_000_000);
  assert.ok(turns.some((t) => /never asks for money/.test(t.text_en || '')), 'transcript keeps the no-money line');
});

test('terms read-back: a "no" re-asks only the line they name; a second "no" goes to review', async () => {
  const answers = [...GUARD_214];
  answers.splice(15, 1, 'नाही', 'पगार', 'नाही');
  const c = await lineCall(answers);
  assert.equal(c.state.answers.terms.ok, false);
  assert.equal(c.state.answers.terms.item, 'pay');
  assert.ok(c.state.review.includes('Did not accept the pay'));
  const bot = store.listTurns(c.id).filter((t) => t.speaker === 'bot');
  assert.equal(bot.filter((t) => t.step === 'terms').length, 1, 'the whole read-back is not repeated');
  assert.match(bot.find((t) => t.step === 'terms_item').text_en, /^The pay is 16,500 rupees a month\. Is that okay\?$/);
});

test('terms read-back: after a "no", a yes to the one line they named is saved with its time', async () => {
  const answers = [...GUARD_214];
  answers.splice(15, 1, 'नाही', 'शिफ्ट', 'हो, चालेल');
  const c = await lineCall(answers);
  assert.equal(c.state.answers.terms.ok, true);
  assert.equal(c.state.answers.terms.rechecked, 'shift');
  assert.ok(c.state.answers.terms.at > 0);
  assert.ok(!c.state.review.some((r) => /accept/.test(r)));
});

test('"stop calling me" at any step: opted out, status not_looking', async () => {
  const c = await lineCall(['हिंदी', 'राजू', 'मुझे कॉल मत करो']);
  assert.equal(c.state.endReason, 'opt_out');
  const w = net.workerByPhone(c.phone);
  assert.equal(w.status, 'not_looking');
  assert.equal(w.consent, false);
});

// ------------------------------------------------------------------ scores

test('fit % = must-haves met / total; intent % from six rule signals', async () => {
  const c = await lineCall(GUARD_214);
  const job = store.getJob('job-214');
  const fit = fitScore(c.state, job);
  assert.equal(fit.total, 4);
  assert.equal(fit.pct, 100);
  const intent = intentScore(c.state, job);
  assert.equal(intent.total, 6);
  const by = Object.fromEntries(intent.signals.map((s) => [s.key, s.met]));
  assert.deepEqual(by, { wants_job: true, starts_soon: true, accepts_pay: true, asked_question: false, finished_call: true, open_similar: true });
  assert.equal(intent.pct, 83);
  assert.ok(intent.signals.every((s) => s.why), 'every signal has a reason');
});

test('fit % uses the job\'s own limits: age 21 to 45 for job 214', () => {
  const job = store.getJob('job-214');
  const s = { answers: { area: { key: 'wakad' }, shift: { ok: true }, aadhaar: { has: true }, age: { value: 19 } }, review: [] };
  assert.equal(fitScore(s, job).pct, 75);
  s.answers.age.value = 46;
  assert.equal(fitScore(s, job).pct, 75);
  s.answers.age.value = 30;
  assert.equal(fitScore(s, job).pct, 100);
});

// ------------------------------------------------------------------ worker profiles

test('one worker per phone number: a second call updates the same profile', async () => {
  const phone = newPhone();
  await lineCall(['हिंदी', 'विजय', 'वाकड', 'सिक्योरिटी', 'पहला', 'मुझे इंसान से बात करनी है'], { phone });
  const first = net.workerByPhone(phone);
  await lineCall(GUARD_214, { phone });
  const second = net.workerByPhone(phone);
  assert.equal(second.id, first.id);
  assert.equal(second.area_key, 'pimpri');
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM workers WHERE phone = ?').get(phone).n, 1);
});

test('worker status after a call', () => {
  assert.equal(net.statusAfterCall(null, { outcome: 'fit', slot: 'mon 11:00' }), 'interviewing');
  assert.equal(net.statusAfterCall('placed', { outcome: 'not_fit' }), 'available', 'a placed worker who calls to ask for work is available again');
  assert.equal(net.statusAfterCall('placed', { outcome: 'not_fit', flow: 'invite' }), 'placed', 'a pool invite never frees a placed worker');
  assert.equal(net.statusAfterCall('available', { optOut: true }), 'not_looking');
});

// ------------------------------------------------------------------ soft leads

test('soft-lead eligibility: consent yes, available, active in 6 months, no open placement', () => {
  const now = Date.now();
  const ok = { consent: true, status: 'available', last_active_at: now - 2 * D };
  assert.equal(net.eligibleForLeads(ok, { now }), true);
  assert.equal(net.eligibleForLeads({ ...ok, consent: false }, { now }), false, 'said no to other jobs');
  assert.equal(net.eligibleForLeads({ ...ok, consent: null }, { now }), false, 'never asked');
  assert.equal(net.eligibleForLeads({ ...ok, status: 'placed' }, { now }), false);
  assert.equal(net.eligibleForLeads({ ...ok, status: 'not_looking' }, { now }), false);
  assert.equal(net.eligibleForLeads({ ...ok, last_active_at: now - 31 * D }, { now }), true, 'a month ago is fine');
  assert.equal(net.eligibleForLeads({ ...ok, last_active_at: now - 179 * D }, { now }), true);
  assert.equal(net.eligibleForLeads({ ...ok, last_active_at: now - 181 * D }, { now }), false, 'over 6 months');
  assert.equal(net.eligibleForLeads(ok, { now, openPlacement: true }), false);
});

test('soft leads are masked: first name + last initial, no phone number, ranked by fit then intent', () => {
  const { own, network, hiddenPlaced } = net.softLeads('quickstaff', 'job-214');
  const rows = [...own, ...network];
  assert.ok(network.length >= 3);
  for (const r of rows) {
    assert.ok(!('phone' in r));
    assert.ok(!JSON.stringify(r).match(/(^|[^0-9])[6-9][0-9]{9}([^0-9]|$)/), 'no phone number anywhere in the row');
    assert.match(r.name, /^\S+( \S\.)?$/);
  }
  for (let i = 1; i < network.length; i++) assert.ok(network[i - 1].fit > network[i].fit || (network[i - 1].fit === network[i].fit && network[i - 1].intent >= network[i].intent));
  assert.ok(hiddenPlaced > 0);
  const names = rows.map((r) => r.name);
  assert.ok(!names.includes('Ramesh G.'), 'placed worker never shown');
  assert.ok(!names.includes('Deepak S.'), 'said no to other jobs: never shown');
  assert.ok(!names.includes('Sagar B.'), 'inactive for over 6 months: not shown');
  assert.ok(!names.includes('Tushar M.'), 'not looking: not shown');
});

test('the number unlocks only after the worker says yes to the new job on the call', async () => {
  const lead = net.softLeads('quickstaff', 'job-214').network.find((r) => r.name === 'Mangesh L.');
  assert.ok(lead, 'Mangesh is a network lead for 214');
  const [lr] = net.requestLeads('quickstaff', 'job-214', [lead.id]);
  assert.throws(() => net.revealContact('quickstaff', lr.id), /unlocks when the worker says yes/);
  answerCall(lr.candidate_id);
  for (const a of ['हो', 'रावेत', 'हो', 'हो आहे', 'अडतीस', 'हो', 'थांबवेन आणि सुपरवायझरला सांगेन', 'सहा वर्षं गार्ड', 'सतरा हजार', 'उद्या', 'हो', 'नाही', 'हो', 'हो', 'हो']) {
    const v = await submitTurn(lr.candidate_id, { text: a, confidence: 0.9 });
    if (v.done) break;
  }
  assert.equal(net.getLeadRequest(lr.id).status, 'accepted');
  const contact = net.revealContact('quickstaff', lr.id);
  assert.equal(contact.phone, '9822041737');
  const row = agency.candidatesForJob('quickstaff', 'job-214').tabs.shortlisted.find((r) => r.id === lr.candidate_id);
  assert.equal(row?.phone, '9822041737', 'the Applications list shows the number once they said yes');
  store.db.prepare("UPDATE lead_requests SET status = 'calling' WHERE id = ?").run(lr.id);
  const hidden = agency.candidatesForJob('quickstaff', 'job-214').tabs.shortlisted.find((r) => r.id === lr.candidate_id);
  assert.equal(hidden?.phone ?? null, null, 'never shown before the yes');
  store.db.prepare("UPDATE lead_requests SET status = 'accepted' WHERE id = ?").run(lr.id);
  assert.throws(() => net.revealContact('securserve', lr.id), /not found/i, 'another agency never sees it');
});

test('a worker who says no on the invite call stays locked and costs nothing', async () => {
  const lead = net.softLeads('quickstaff', 'job-214').network.find((r) => r.name === 'Prakash J.');
  const [lr] = net.requestLeads('quickstaff', 'job-214', [lead.id]);
  answerCall(lr.candidate_id);
  await submitTurn(lr.candidate_id, { text: 'नाही, मला नको', confidence: 0.9 });
  assert.equal(net.getLeadRequest(lr.id).status, 'declined');
  assert.throws(() => net.revealContact('quickstaff', lr.id));
  const unlocked = store.db.prepare("SELECT COUNT(*) n FROM billing_events WHERE kind = 'lead_unlocked' AND ref = ?").get(lr.id).n;
  assert.equal(unlocked, 0);
});

test('workers Kaamyab already called stay on the list with how the call went; only "no answer" can be called again', () => {
  const start = net.softLeads('quickstaff', 'job-214');
  const lead = start.network.find((r) => !['Mangesh L.', 'Prakash J.'].includes(r.name) && net.workerHistory('quickstaff', r.id).events.length === 0);
  assert.ok(lead, 'someone left to call for 214');
  const [lr] = net.requestLeads('quickstaff', 'job-214', [lead.id]);
  let l = net.softLeads('quickstaff', 'job-214');
  assert.ok(![...l.own, ...l.network].some((r) => r.id === lead.id), 'no longer counted as someone to call');
  let row = l.called.find((r) => r.id === lead.id);
  assert.equal(row?.call.status, 'calling', 'still listed, with the call status');
  assert.equal(row.canCall, false);
  assert.equal(net.requestLeads('quickstaff', 'job-214', [lead.id]).length, 0, 'never two calls at once');
  // Earlier tests: Mangesh said yes, Prakash said no. Both stay listed; neither can be called again.
  const yes = l.called.find((r) => r.call.status === 'accepted');
  assert.match(yes?.name || '', /^Mangesh [^ .]{2,}$/, 'full name once they said yes');
  assert.equal(l.called.find((r) => r.name === 'Prakash J.')?.call.status, 'declined');
  assert.ok(l.called.every((r) => !('phone' in r)), 'no phone number in the list');
  // No answer after 3 tries: can be called again, and the history keeps both calls.
  store.db.prepare("UPDATE lead_requests SET status = 'no_answer', tries = 3 WHERE id = ?").run(lr.id);
  row = net.softLeads('quickstaff', 'job-214').called.find((r) => r.id === lead.id);
  assert.equal(row.canCall, true);
  assert.equal(net.requestLeads('quickstaff', 'job-214', [lead.id]).length, 1);
  row = net.softLeads('quickstaff', 'job-214').called.find((r) => r.id === lead.id);
  assert.equal(row.call.status, 'calling');
  assert.equal(row.call.times, 2);
  const h = net.workerHistory('quickstaff', lead.id);
  assert.equal(h.counts.weCalled, 2);
  assert.deepEqual(h.events.filter((e) => e.kind === 'we_called').map((e) => e.status).sort(), ['calling', 'no_answer']);
  assert.equal(h.worker.phone, null, 'number stays locked until they say yes');
  assert.match(h.worker.name, /^\S+( \S\.)?$/);
});

test('worker history: shows the number after a yes, and only this agency\'s calls', () => {
  const mangesh = net.workerByPhone('9822041737');
  const h = net.workerHistory('quickstaff', mangesh.id);
  assert.equal(h.worker.phone, '9822041737');
  const ev = h.events.find((e) => e.kind === 'we_called' && e.status === 'accepted');
  assert.equal(ev?.job?.number, '214');
  assert.ok(ev.candidateId, 'scorecard link once they said yes');
  const other = net.workerHistory('securserve', mangesh.id);
  assert.equal(other.events.length, 0, 'another agency never sees these calls');
  assert.equal(other.worker.phone, null);
  assert.throws(() => net.workerHistory('quickstaff', 'no-such-worker'), /not found/i);
});

// ------------------------------------------------------------------ placements

test('joining sets the worker to placed in the same step, and removes them from every soft-lead list', async () => {
  const c = await lineCall(GUARD_214, { phone: '9822041799' });
  // Make them visible first: consent yes, available.
  const w = net.workerByPhone('9822041799');
  net.updateWorker(w.id, { status: 'available' });
  const before = net.softLeads('quickstaff', 'job-217');
  const inBefore = [...before.own, ...before.network].some((r) => r.id === w.id);
  net.markJoined('quickstaff', c.id);
  assert.equal(net.getWorker(w.id).status, 'placed');
  for (const job of ['job-214', 'job-215', 'job-216', 'job-217']) {
    const l = net.softLeads('quickstaff', job);
    assert.ok(![...l.own, ...l.network].some((r) => r.id === w.id), `hidden for ${job}`);
  }
  assert.equal(typeof inBefore, 'boolean');
});

test('day-7 check-in: still working stays working; left -> available again', async () => {
  const c = await lineCall(GUARD_214, { phone: '9822041798', now: Date.now() - 8 * D });
  const p = net.markJoined('quickstaff', c.id, Date.now() - 8 * D);
  assert.equal(net.day7State(p), 'due');
  net.recordCheckIn('quickstaff', p.id, { stillWorking: true });
  assert.equal(net.day7State(net.getPlacement(p.id)), 'working');

  const c2 = await lineCall(GUARD_214, { phone: '9822041797' });
  const p2 = net.markJoined('quickstaff', c2.id, Date.now() - 8 * D);
  net.recordCheckIn('quickstaff', p2.id, { stillWorking: false, issue: 'Pay late' });
  assert.equal(net.getWorker(p2.worker_id).status, 'available');
  assert.equal(net.getPlacement(p2.id).status, 'left');
});

test('session view for the worker: job choices during the pick, and the slip after the call', async () => {
  const id = startLineCall({ agencyId: 'quickstaff', lang: 'mr', phone: newPhone() });
  answerCall(id);
  for (const a of ['मराठी', 'संतोष', 'वाकड', 'सिक्युरिटी']) await submitTurn(id, { text: a, confidence: 0.9 });
  const v = sessionView(id);
  assert.equal(v.step, 'pick');
  assert.ok(v.picks.length >= 1 && v.picks[0].number);
  assert.equal(v.flow, 'line');
});

test('line call in LLM mode: before a job is picked the turn runs on the rules, then the model takes over', async () => {
  // Regression: the first turn ("Hindi") of an inbound call crashed reading job.must_haves.
  const calls = [];
  const converse = async (context) => { calls.push(context.step); return { ok: false, reason: 'stub', ms: 1 }; };
  const id = startLineCall({ agencyId: 'quickstaff', lang: 'mr', phone: newPhone(), channel: 'inbound_call' });
  answerCall(id);
  for (const a of ['हिंदी', 'रवि कुमार', 'थेरगांव', 'सिक्योरिटी', 'पहला']) await submitTurn(id, { text: a, confidence: 0.9 }, { converse });
  const c = store.getCandidate(id);
  assert.equal(c.state.jobId, 'job-214');
  assert.equal(calls.length, 0, 'no model call before the job is known');
  await submitTurn(id, { text: 'हाँ', confidence: 0.9 }, { converse });
  assert.equal(calls.length, 1, 'the model is asked once the job is known');
});

test('calls for a job: masked until yes, with fit from the last call until this call has one', () => {
  const list = net.leadRequestsForJob('quickstaff', 'job-214');
  assert.ok(list.length > 0);
  for (const l of list) {
    assert.ok(l.candidateId, 'every call opens a scorecard');
    assert.ok(l.initials && l.language !== undefined && typeof l.summary === 'string');
    if (l.status !== 'accepted') assert.equal(l.phone, null, 'no number before yes');
  }
  const waiting = list.find((l) => l.status !== 'accepted');
  const sc = agency.scorecard('quickstaff', waiting.candidateId);
  assert.equal(sc.locked, true);
  assert.equal(sc.phone, null);
  assert.match(sc.name, /^\S+ \S\.$/, 'first name and last initial only');
  assert.equal(sc.lead.status, waiting.status);
  assert.ok(sc.profile, 'a call that did not reach the must-haves shows the profile fit');
  assert.equal(sc.profile.fit.pct, waiting.fit);
  assert.ok(sc.profile.must.length > 0 && sc.profile.must.every((m) => m.label && m.evidence));
  const yes = list.find((l) => l.status === 'accepted');
  if (yes) {
    const open = agency.scorecard('quickstaff', yes.candidateId);
    assert.equal(open.locked, false);
    assert.ok(open.phone);
  }
});

test('a job paid by the day asks the daily pay and understands "fifteen hundred"', async () => {
  const { extractPay } = await import('../engine/extract.js');
  assert.equal(extractPay('पंद्रह सौ', 'hi', 'day').value, 1500);
  assert.equal(extractPay('1500', 'en', 'day').value, 1500);
  assert.equal(extractPay('16000', 'en').value, 16000);
  assert.equal(extractPay('पंधराशे', 'mr', 'day').value, 1500);
  assert.equal(extractPay('नऊशे', 'mr', 'day').value, 900);
  const c = await lineCall(['हिंदी', 'मनोज', 'हडपसर', 'बाउंसर', '220', 'हाँ', 'हाँ', 'हाँ', '28', 'हाँ', 'हाँ', 'हाँ, क्लब में', 'हाँ, शादियों में भीड़ संभाली है', 'पंद्रह सौ', 'कभी भी'], { lang: 'hi' });
  const ask = store.listTurns(c.id).find((t) => t.step === 'pay' && t.speaker === 'bot');
  assert.match(ask.text_en, /daily pay/);
  assert.equal(c.state.answers.pay.value, 1500);
});

test('the presenter demo worker comes only from DEMO_WORKER_PHONE, and is added once', async () => {
  const { addDemoWorker } = await import('../seed.js');
  delete process.env.DEMO_WORKER_PHONE;
  assert.equal(addDemoWorker(), false);
  process.env.DEMO_WORKER_PHONE = '+91 90000 77777';
  assert.equal(addDemoWorker(), true);
  assert.equal(addDemoWorker(), false, 'never added twice');
  const w = net.workerByPhone('9000077777');
  assert.equal(w.status, 'available');
  assert.ok(w.consent);
  delete process.env.DEMO_WORKER_PHONE;
});

// ------------------------------------------------------------------ call length and where callers heard about the job

test('a direct call asks once where they got the number; any answer is accepted and never re-asked', async () => {
  const c = await lineCall(GUARD_214.slice(0, -2).concat(['उम्म्म']), { phone: '9822077001' });
  assert.equal(c.state.answers.heard.key, 'other', 'an unclear answer is "somewhere else"');
  assert.equal(c.state.step, 'slot', 'straight on to the interview slot');
  const w = await lineCall(GUARD_214, { phone: '9822077002' });
  assert.equal(w.state.answers.heard.key, 'whatsapp');
  assert.equal(w.status, 'fit');
});

test('every hiring-line call is stored the same way: no "came from", and the caller is asked where they heard', async () => {
  for (const channel of ['whatsapp_link', 'referral', 'inbound_call']) {
    const id = startLineCall({ agencyId: 'quickstaff', lang: 'mr', phone: newPhone(), channel, ref: 'X' });
    const c = store.getCandidate(id);
    assert.equal(c.channel, 'inbound_call');
    assert.equal(c.referred_by, null);
    assert.equal(c.state.askHeard, true);
  }
});

test('where they heard: the words map to a source', async () => {
  const { extractHeard } = await import('../engine/extract.js');
  assert.equal(extractHeard('WhatsApp ग्रुप पर देखा'), 'whatsapp');
  assert.equal(extractHeard('गेट पर पोस्टर लगा था'), 'poster');
  assert.equal(extractHeard('मित्राने सांगितलं'), 'friend');
  assert.equal(extractHeard('apna app pe'), 'portal');
  assert.equal(extractHeard('पता नहीं'), 'other');
});

test('a worker question is answered once, then the call moves on (no "any other question?")', async () => {
  const c = await lineCall(GUARD_214.slice(0, 14).concat(['PF कापतात का?']), { phone: '9822077005' });
  assert.equal(c.state.step, 'terms', 'after one answer: the job read-back');
});

test('"what?" re-asks at most twice, then the step moves on', async () => {
  const c = await lineCall(['मराठी', 'काय?', 'काय?', 'काय?', 'काय?', 'काय?'], { phone: '9822077006' });
  assert.notEqual(c.state.step, 'name', 'not stuck on the name question');
});

test('best places to share, by kind of work: from callers\' answers and links, newest 90 days', () => {
  const rows = agency.channelsByRole('quickstaff');
  const guard = rows.find((r) => r.role === 'security_guard');
  assert.ok(guard && guard.calls > 0);
  assert.equal(guard.sources[0].key, 'whatsapp');
  assert.ok(guard.sources.every((s) => s.key !== 'unknown'), 'unknown sources are left out');
  assert.equal(guard.sources.reduce((n, s) => n + s.calls, 0), guard.calls);
});
