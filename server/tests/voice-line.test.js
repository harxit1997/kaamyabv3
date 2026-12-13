// The real phone line: Sarvam's agent calls start/turn tools, the engine decides, the webhook closes up.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import * as store from '../db.js';
import { seedIfEmpty } from '../seed.js';
// Turns a few seconds apart, as on a real call (the agent speaks between them).
let clock = Date.now();
const tick = () => (clock += 5000);
import { startPhone, phoneTurn, endPhone, checkToolKey, checkWebhook, inboundMissing, agentSetup } from '../voice-line.js';

await seedIfEmpty({ quiet: true });

process.env.SARVAM_VA_TOOL_KEY = 'test-tool-key-123';
process.env.SARVAM_VA_WEBHOOK_SIGNING_SECRET = 'sign-secret';

const req = (headers = {}, query = {}, rawBody = '') => ({ get: (k) => headers[k.toLowerCase()], query, rawBody });

const SCRIPT = ['मराठी', 'संतोष पवार', 'पिंपरी', 'सिक्युरिटी', '214', 'हो चालेल', 'हो आहे', 'चौतीस', 'हो बरोबर',
  'त्याला थांबवून सुपरवायझरला फोन करेन', 'दोन वर्षं सोसायटीत', 'सोळा हजार', 'सोमवारपासून', 'हो', 'नाही', 'हो', 'हो', 'WhatsApp ग्रुपवर', 'हो'];

test('tool key: missing or wrong key is refused, the right one passes', () => {
  assert.throws(() => checkToolKey(req()), (e) => e.status === 401);
  assert.throws(() => checkToolKey(req({ 'x-kaamyab-key': 'nope' })), (e) => e.status === 401);
  assert.doesNotThrow(() => checkToolKey(req({ 'x-kaamyab-key': 'test-tool-key-123' })));
  assert.doesNotThrow(() => checkToolKey(req({ authorization: 'Bearer test-tool-key-123' })));
});

test('webhook: Sarvam signature or ?key= is accepted, anything else is refused', () => {
  const now = Date.now();
  const ts = String(Math.floor(now / 1000));
  const body = '{"interaction_id":"x"}';
  const sig = `sha256=${createHmac('sha256', 'sign-secret').update(`${ts}.${body}`).digest('hex')}`;
  assert.doesNotThrow(() => checkWebhook(req({ 'sarvam-signature': sig, 'sarvam-timestamp': ts }, {}, body), now));
  assert.throws(() => checkWebhook(req({ 'sarvam-signature': sig, 'sarvam-timestamp': ts }, {}, body + ' '), now), (e) => e.status === 401);
  assert.throws(() => checkWebhook(req({ 'sarvam-signature': sig, 'sarvam-timestamp': String(Number(ts) - 900) }, {}, body), now), (e) => e.status === 401);
  assert.doesNotThrow(() => checkWebhook(req({}, { key: 'test-tool-key-123' })));
  assert.throws(() => checkWebhook(req({}, {})), (e) => e.status === 401);
});

test('inbound call: start greets, every turn is driven by the engine, the webhook stores the transcript', async () => {
  const s = startPhone({ caller: '+91 98220 11223', interaction_id: 'int-001', agent_number: '02048701122' });
  assert.ok(s.call_id);
  assert.match(s.first_message, /रिया|Riya|रिया/);
  assert.doesNotMatch(s.first_message, /रुपया|rupee/i, 'the greeting is short so the caller can cut in');
  let c = store.getCandidate(s.call_id);
  assert.equal(c.channel, 'inbound_call');
  assert.equal(c.phone, '9822011223');
  assert.equal(c.agency_id, 'quickstaff');
  assert.equal(c.status, 'on_call');

  let last;
  let first = true;
  for (const said of SCRIPT) {
    last = await phoneTurn({ call_id: s.call_id, said }, tick());
    assert.equal(typeof last.say, 'string');
    if (first) assert.match(last.say, /रुपया|rupee/i, 'the no-money line comes right after the language');
    first = false;
    if (last.done) break;
  }
  assert.equal(last.done, true);
  c = store.getCandidate(s.call_id);
  assert.equal(c.job_id, 'job-214');
  assert.equal(c.status, 'fit');

  // After the end, a stray turn just says done.
  assert.deepEqual((await phoneTurn({ call_id: s.call_id, said: 'हॅलो' }, tick())).done, true);

  const out = endPhone({ interaction_id: 'int-001', user_phone_number: '+919822011223', duration: 245,
    interaction_transcript: [{ role: 'agent', en_text: 'Hello', indic_text: 'नमस्कार' }, { role: 'user', en_text: 'Marathi', indic_text: 'मराठी' }] });
  assert.equal(out.call_id, s.call_id);
  c = store.getCandidate(s.call_id);
  assert.equal(c.phone_call.duration, 245);
  assert.equal(c.phone_call.interaction_id, 'int-001');
  assert.equal(c.phone_call.transcript.length, 2);
  assert.equal(c.phone_call.transcript[1].role, 'worker');
  assert.equal(c.status, 'fit', 'the webhook never changes a finished outcome');
});

test('turns can be matched by interaction id when the agent loses the call id', async () => {
  const s = startPhone({ caller: '9822099001', interaction_id: 'int-002' });
  const v = await phoneTurn({ interaction_id: 'int-002', said: 'हिंदी' }, tick());
  assert.equal(v.done, false);
  assert.equal(store.getCandidate(s.call_id).lang, 'hi');
});

test('silence is a turn: the engine repeats or moves on, it never guesses an answer', async () => {
  const s = startPhone({ caller: '9822099002', interaction_id: 'int-003' });
  const v = await phoneTurn({ call_id: s.call_id, said: '' }, tick());
  assert.ok(v.say.length > 0);
  assert.equal(store.getCandidate(s.call_id).state.answers.language, undefined);
});

test('a call cut off mid-interview is closed as a call back, not a fit', async () => {
  const s = startPhone({ caller: '9822099003', interaction_id: 'int-004' });
  for (const said of SCRIPT.slice(0, 6)) await phoneTurn({ call_id: s.call_id, said }, tick());
  endPhone({ interaction_id: 'int-004', duration: 60 });
  const c = store.getCandidate(s.call_id);
  assert.notEqual(c.status, 'on_call');
  assert.notEqual(c.status, 'fit');
});

test('if the agent never used the tools, the interview is rebuilt from its variables', () => {
  const out = endPhone({ interaction_id: 'int-005', user_phone_number: '9822099004', duration: 200, final_agent_variables: {
    language: 'Hindi', caller_name: 'Rakesh', candidate_area: 'Wakad', work_type: 'security', job_number: '214', shift_ok: 'yes', has_aadhaar: 'yes',
    age: '30', readback_ok: 'yes', role_answer_1: 'supervisor ko bulaunga', role_answer_2: 'do saal', expected_pay: '16000', join_date: 'kal',
    other_roles_ok: 'no', travel_km: '10', candidate_questions: 'no', terms_confirmed: 'yes', pool_consent: 'yes', interview_slot: 'yes' } });
  const c = store.getCandidate(out.call_id);
  assert.notEqual(c.status, 'on_call');
  assert.equal(c.phone_call.duration, 200);
  assert.equal(c.status, 'fit');
  assert.equal(c.job_id, 'job-214');
  assert.equal(c.name, 'Rakesh');
});

test('a "no" in the variables never becomes a yes', () => {
  const out = endPhone({ interaction_id: 'int-006', user_phone_number: '9822099005', duration: 90, final_agent_variables: {
    language: 'Hindi', caller_name: 'Vikas', candidate_area: 'Wakad', job_number: '214', shift_ok: 'no', has_aadhaar: 'yes', age: '30' } });
  const c = store.getCandidate(out.call_id);
  assert.notEqual(c.status, 'fit');
});

test('setup text names the tools and never contains the key', () => {
  process.env.PUBLIC_URL = 'https://kaamyab.example';
  const s = agentSetup();
  const text = JSON.stringify(s);
  assert.ok(!text.includes('test-tool-key-123'));
  assert.match(s.tools[0].url, /\/api\/voice\/sarvam\/start$/);
  assert.equal(s.inbound_hours.end_time, '23:59');
  delete process.env.PUBLIC_URL;
  assert.ok(inboundMissing().includes('PUBLIC_URL'));
});

test('a call started without the caller number gets it from the end-of-call webhook, with a worker profile', async () => {
  // Sarvam's on-start tool cannot send the caller's number; the webhook carries user_phone_number.
  const s = startPhone({});
  for (const said of SCRIPT) if ((await phoneTurn({ call_id: s.call_id, said }, tick())).done) break;
  let c = store.getCandidate(s.call_id);
  assert.equal(c.phone, '');
  assert.equal(c.worker_id ?? null, null, 'no profile without a number');
  endPhone({ interaction_id: 'int-nophone', user_phone_number: '+919822077001', duration: 180, final_agent_variables: { call_id: s.call_id } });
  c = store.getCandidate(s.call_id);
  assert.equal(c.phone, '9822077001');
  assert.ok(c.worker_id, 'worker profile created from the webhook number');
  assert.equal(store.db.prepare('SELECT phone FROM workers WHERE id = ?').get(c.worker_id).phone, '9822077001');
  assert.equal(c.status, 'fit');
});

test('the same words sent twice at once (a tool retry) are one turn, not two answers', async () => {
  const s = startPhone({ caller: '9822011999', interaction_id: 'int-dup' });
  const t = tick();
  const [a, b] = await Promise.all([phoneTurn({ call_id: s.call_id, said: 'हिंदी' }, t), phoneTurn({ call_id: s.call_id, said: 'हिंदी' }, t + 50)]);
  assert.equal(a.say, b.say);
  // Half a second after the reply: still the same turn.
  const c = await phoneTurn({ call_id: s.call_id, said: 'हिंदी' }, t + 500);
  assert.equal(c.say, a.say);
  const bots = store.listTurns(s.call_id).filter((x) => x.speaker === 'candidate');
  assert.equal(bots.length, 1);
});

test('hiring line: "no other question" at the questions step does not leave the job', async () => {
  const s = startPhone({ caller: '9822011998', interaction_id: 'int-q' });
  const script = ['हिंदी', 'रमेश', 'वाकड', 'सिक्योरिटी', '1', 'हाँ', 'हाँ', '30', 'हाँ', 'उसे गेट पर रोकूँगा और सुपरवाइज़र को बताऊँगा', 'हाँ, दो साल मॉल में गार्ड था', '16000', 'कल से', 'हाँ'];
  let r;
  for (const said of script) {
    r = await phoneTurn({ call_id: s.call_id, said }, tick());
    if (store.getCandidate(s.call_id).state.step === 'questions') break;
  }
  assert.equal(store.getCandidate(s.call_id).state.step, 'questions');
  const job = store.getCandidate(s.call_id).state.jobId;
  r = await phoneTurn({ call_id: s.call_id, said: 'नहीं और कोई सवाल नहीं है' }, tick());
  const st = store.getCandidate(s.call_id).state;
  assert.equal(st.jobId, job);
  assert.notEqual(st.step, 'pick');
});
