// The Sarvam AI agent and the phone-call webhook, with no network: the agent is a stub and the
// webhook payload is a fixture shaped like Sarvam's documented instant-outbound payload.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../db.js';
import { seedIfEmpty } from '../seed.js';
import { applyToJob, answerCall, submitTurn, candidateDetail } from '../service.js';
import { applyPhoneResult, callVariables } from '../phone.js';
import { answerSpec } from '../providers/sarvam-agent.js';
import { verifyWebhookToken, webhookToken, e164 } from '../providers/sarvam-phone.js';
import { loginWorker } from '../auth.js';

await seedIfEmpty({ quiet: true });
let n = 0;
function newCall(lang = 'hi') {
  const user = loginWorker({ phone: `90000100${String(++n).padStart(2, '0')}`, name: 'Test Worker', lang });
  return applyToJob({ jobId: 'picker-hadapsar', user, lang });
}

test('agent interprets a reply the rules missed, and the same rules then decide', async () => {
  const id = newCall('hi');
  answerCall(id);
  await submitTurn(id, { text: 'हाँ', confidence: 1 });
  const calls = [];
  const agent = {
    interpret: async (a) => { calls.push(a); return { type: 'answer', value: 'Hadapsar' }; },
    answerQuestion: async () => null,
  };
  const said = 'मैं हडसन में रहता हूँ गाडीतळ के पास';
  const v = await submitTurn(id, { text: said, confidence: 0.9 }, { agent });
  assert.equal(calls.length, 1, 'agent called once');
  assert.equal(calls[0].step, 'area');
  assert.equal(v.step, 'shift', 'moved on to the next question');
  assert.equal(v.candidateTurn.text, said, 'keeps what the worker said');
  assert.deepEqual(v.candidateTurn.agent, { type: 'understood', value: 'Hadapsar' });
  const stored = store.getCandidate(id).state.answers.area;
  assert.equal(stored.key, 'hadapsar');
  assert.equal(stored.text, said);
});

test('agent is not called when the rules understand the reply', async () => {
  const id = newCall('hi');
  answerCall(id);
  let called = 0;
  const agent = { interpret: async () => { called++; return null; }, answerQuestion: async () => { called++; return null; } };
  await submitTurn(id, { text: 'हाँ जी', confidence: 1 }, { agent });
  await submitTurn(id, { text: 'हडपसर', confidence: 1 }, { agent });
  assert.equal(called, 0);
});

test('a question from the worker is answered (job facts from the record, never the model), then "shall we continue?", without using up a retry', async () => {
  const id = newCall('hi');
  answerCall(id);
  await submitTurn(id, { text: 'हाँ', confidence: 1 });
  await submitTurn(id, { text: 'हडपसर', confidence: 1 });
  const before = store.getCandidate(id).state;
  let asked = 0;
  const agent = { interpret: async () => { asked++; return { type: 'question', reply: 'हाँ, PF मिलेगा।', reply_en: 'Yes, there is PF.' }; }, answerQuestion: async () => null };
  const v = await submitTurn(id, { text: 'PF मिलेगा क्या?', confidence: 0.9 }, { agent });
  assert.equal(v.step, 'shift');
  assert.equal(asked, 0, 'PF is a job fact: answered from the record, the model is not asked');
  const after = store.getCandidate(id).state;
  assert.equal(after.tries, before.tries, 'retry ladder did not move');
  assert.equal(after.paused, true);
  assert.match(v.newMessages[0].text, /क्या इंटरव्यू आगे बढ़ाएँ, या आपका कोई और सवाल है\?$/);
  // A question the record has no topic for goes to the helper; its checked answer, then the pause.
  const helper = { interpret: async () => ({ type: 'question', reply: 'यह मैं एजेंसी से पूछकर बताऊँगी।', reply_en: 'I will ask the agency.' }), answerQuestion: async () => null };
  const w = await submitTurn(id, { text: 'वहाँ गाड़ी खड़ी करने की जगह मिलेगी', confidence: 0.9 }, { agent: helper });
  assert.ok(w.newMessages[0].text.startsWith('यह मैं एजेंसी से पूछकर बताऊँगी।'), w.newMessages[0].text);
  assert.equal(w.newMessages[0].agent.type, 'answer');
  assert.match(w.newMessages[0].text, /आपका कोई और सवाल है\?$/);
});

test('an agent answer that the rules still cannot use falls back to the normal retry', async () => {
  const id = newCall('hi');
  answerCall(id);
  await submitTurn(id, { text: 'हाँ', confidence: 1 });
  const agent = { interpret: async () => ({ type: 'answer', value: 'Atlantis' }), answerQuestion: async () => null };
  const v = await submitTurn(id, { text: 'कहीं दूर', confidence: 0.9 }, { agent });
  assert.equal(v.step, 'area');
  assert.equal(store.getCandidate(id).state.tries, 1);
  assert.equal(v.candidateTurn.agent, undefined);
});

test('agent failures never break the call', async () => {
  const id = newCall('mr');
  answerCall(id);
  await submitTurn(id, { text: 'हो', confidence: 1 });
  const agent = { interpret: async () => { throw new Error('network down'); }, answerQuestion: async () => null };
  const v = await submitTurn(id, { text: 'काहीतरी वेगळंच', confidence: 0.9 }, { agent });
  assert.equal(v.step, 'area');
  assert.equal(store.getCandidate(id).state.tries, 1);
});

test('canonical answer formats are strict', () => {
  const job = { slots: ['tue 10:00', 'wed 16:00'] };
  const yn = answerSpec('shift', 'ask', job);
  assert.ok(yn.valid('yes') && yn.valid('no') && !yn.valid('haan'));
  assert.ok(answerSpec('area', 'ask', job).valid('Hadapsar'));
  assert.ok(!answerSpec('area', 'ask', job).valid('Atlantis'));
  assert.equal(answerSpec('area', 'yesno', job).kind, 'yesno');
  assert.ok(answerSpec('slot', 'ask', job).valid('wednesday') && !answerSpec('slot', 'ask', job).valid('friday'));
  assert.equal(answerSpec('q1', 'ask', job), null, 'role answers are never rewritten');
});

test('phone webhook: answers replay through the engine and produce a scorecard', () => {
  const id = newCall('mr');
  const vars = callVariables(store.getCandidate(id));
  assert.equal(vars.language, 'Marathi');
  assert.ok(vars.role_question_1 && vars.interview_slots.includes(';'));
  const r = applyPhoneResult(id, {
    attempt_id: 'att_1', status: 'connected', duration: 210,
    final_agent_variables: {
      consent: 'yes', candidate_area: 'Hadapsar', shift_ok: 'yes', has_aadhaar: 'yes', age: '24', readback_ok: 'yes',
      role_answer_1: 'I will tell the supervisor and check the shelf again',
      role_answer_2: 'Two years in a warehouse doing packing',
      expected_pay: '16000', join_date: 'tomorrow', candidate_questions: 'no', interview_slot: 'wednesday',
      other_roles_ok: 'yes', travel_km: '10', terms_confirmed: 'yes', pool_consent: 'yes',
    },
    interaction_transcript: [{ role: 'agent', en_text: 'Hello, this is Kaamyab from QuickStaff.' }, { role: 'user', en_text: 'Yes, go ahead.' }],
  });
  assert.equal(r.outcome, 'fit');
  const c = store.getCandidate(id);
  assert.equal(c.status, 'fit');
  assert.equal(c.slot, 'wed 16:00');
  assert.equal(c.phone_call.status, 'connected');
  assert.equal(c.scorecard.outcome, 'fit');
  const d = candidateDetail(id);
  assert.equal(d.turns.length, 2, 'the real phone transcript is stored');
  assert.equal(d.turns[1].speaker, 'candidate');
});

test('phone webhook: a failed must-have is not fit, a missed call is a call-back', () => {
  const a = newCall('hi');
  applyPhoneResult(a, { status: 'connected', duration: 90, final_agent_variables: { consent: 'yes', candidate_area: 'Hadapsar', shift_ok: 'no', has_aadhaar: 'yes', age: '30', readback_ok: 'yes', accept_other_job: 'no' } });
  assert.ok(['not_fit', 'rematched'].includes(store.getCandidate(a).status));
  assert.equal(store.getCandidate(a).state.answers.shift.ok, false, 'a "no" stays a no');
  const b = newCall('hi');
  applyPhoneResult(b, { status: 'no_answer', duration: 0 });
  assert.equal(store.getCandidate(b).status, 'callback');
  // A result that arrives after the worker already interviewed in the app changes nothing.
  const c = newCall('hi');
  answerCall(c);
  assert.equal(applyPhoneResult(c, { status: 'connected' }).applied, false);
  assert.equal(store.getCandidate(c).status, 'on_call');
});

test('phone webhook: a missing answer is never turned into a yes or a no', () => {
  const id = newCall('hi');
  // No read-back, slot or consent captured: the engine must not invent them.
  applyPhoneResult(id, { status: 'connected', duration: 60, final_agent_variables: { consent: 'yes', candidate_area: 'Hadapsar', shift_ok: 'yes', has_aadhaar: 'yes', age: '30' } });
  const c = store.getCandidate(id);
  assert.notEqual(c.status, 'fit');
  assert.equal(c.state.answers.readback, undefined);
  assert.ok(!c.slot, 'no interview slot was booked');
  assert.ok(c.state.review.includes('Rebuilt from agent variables'));
});

test('phone webhook token is per call and checked in constant time', () => {
  process.env.SARVAM_VA_WEBHOOK_SECRET = 'test-secret';
  const tok = webhookToken('abc123');
  assert.ok(verifyWebhookToken('abc123', tok));
  assert.ok(!verifyWebhookToken('abc124', tok));
  assert.ok(!verifyWebhookToken('abc123', 'x'.repeat(32)));
  assert.ok(!verifyWebhookToken('abc123', undefined));
  assert.equal(e164('98765 43210'), '+919876543210');
  delete process.env.SARVAM_VA_WEBHOOK_SECRET;
});
