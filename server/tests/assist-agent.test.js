// How the conversational assist (SARVAM_CHAT) and the AI agent (sarvam-agent.js) work together,
// with no network: both are stubs. The assist reads every answer first; the agent runs only when
// the answer is still not understood; and neither may turn a heard "no" into a "yes".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../db.js';
import { seedIfEmpty } from '../seed.js';
import { applyToJob, answerCall, submitTurn } from '../service.js';
import { loginWorker } from '../auth.js';

await seedIfEmpty({ quiet: true });
let n = 0;
function newCall(lang = 'hi') {
  const user = loginWorker({ phone: `90000200${String(++n).padStart(2, '0')}`, name: 'Test Worker', lang });
  const id = applyToJob({ jobId: 'picker-hadapsar', user, lang });
  answerCall(id);
  return id;
}

const READING = { intent: 'answer', yes_no: 'unclear', area: null, number: null, join: null, topics: [] };
const assistSays = (ai, reply = null, reply_en = null) => async () => ({ ai: { ...READING, ...ai }, reply, reply_en });
function stubAgent(result) {
  const calls = [];
  return { calls, interpret: async (a) => { calls.push(a); return result; }, answerQuestion: async () => null };
}

test('the agent\'s "yes" is dropped when the rules heard a "yes... no" mix', async () => {
  const id = newCall();
  await submitTurn(id, { text: 'हाँ', confidence: 1 });
  await submitTurn(id, { text: 'मुंढवा', confidence: 1 });
  const agent = stubAgent({ type: 'answer', value: 'yes' });
  const v = await submitTurn(id, { text: 'हाँ... नहीं', confidence: 0.9 }, { agent });
  assert.equal(agent.calls.length, 1, 'the agent was asked');
  assert.equal(v.step, 'shift', 'but the shift question is asked again');
  assert.equal(store.getCandidate(id).state.answers.shift, undefined);
});

test('when the assist understood the answer, the agent is not called', async () => {
  const id = newCall();
  await submitTurn(id, { text: 'हाँ', confidence: 1 });
  const agent = stubAgent({ type: 'answer', value: 'Kharadi' });
  const v = await submitTurn(id, { text: 'बस डिपो के पीछे रहता हूँ', confidence: 0.9 },
    { agent, interpret: assistSays({ area: 'magarpatta' }, 'अच्छा, मगरपट्टा।', 'I see, Magarpatta.') });
  assert.equal(agent.calls.length, 0);
  assert.equal(v.step, 'shift');
  assert.equal(store.getCandidate(id).state.answers.area.key, 'magarpatta');
  assert.ok(v.newMessages[0].text.startsWith('अच्छा, मगरपट्टा।'), 'acknowledgement before the next question');
});

test('when the assist could not help, the agent still gets its turn', async () => {
  const id = newCall();
  await submitTurn(id, { text: 'हाँ', confidence: 1 });
  const agent = stubAgent({ type: 'answer', value: 'Hadapsar' });
  const v = await submitTurn(id, { text: 'मैं हडसन में रहता हूँ', confidence: 0.9 }, { agent, interpret: assistSays({ intent: 'unclear' }) });
  assert.equal(agent.calls.length, 1);
  assert.equal(v.step, 'shift');
  assert.equal(store.getCandidate(id).state.answers.area.key, 'hadapsar');
});

test('no acknowledgement when the assist did not understand the answer itself', async () => {
  const id = newCall();
  await submitTurn(id, { text: 'हाँ', confidence: 1 });
  await submitTurn(id, { text: 'मुंढवा', confidence: 1 });
  const agent = stubAgent({ type: 'answer', value: 'no' });
  const v = await submitTurn(id, { text: 'हाँ... नहीं', confidence: 0.9 },
    { agent, interpret: assistSays({ yes_no: 'unclear' }, 'अच्छा, आपका जवाब स्पष्ट नहीं हुआ।', 'Your answer was not clear.') });
  assert.equal(v.step, 'aadhaar', 'the agent read the mix as "no" (never "yes")');
  assert.equal(store.getCandidate(id).state.answers.shift.ok, false);
  assert.ok(!v.newMessages[0].text.includes('स्पष्ट'), 'the assist line is not spoken');
});

test('a mid-call question with a scripted answer stays with the assist; others go to the agent', async () => {
  const id = newCall();
  await submitTurn(id, { text: 'हाँ', confidence: 1 });
  await submitTurn(id, { text: 'मुंढवा', confidence: 1 });
  const agent = stubAgent({ type: 'question', reply: 'हाँ, कैंटीन में खाना मिलता है।', reply_en: 'Yes, there is a canteen.' });
  let v = await submitTurn(id, { text: 'पगार कितना मिलेगा', confidence: 0.9 }, { agent, interpret: assistSays({ intent: 'question', topics: ['pay'] }) });
  assert.equal(agent.calls.length, 0, 'pay: scripted answer from the job');
  assert.ok(v.newMessages[0].text.includes('₹'));
  v = await submitTurn(id, { text: 'खाना मिलेगा क्या', confidence: 0.9 }, { agent, interpret: assistSays({ intent: 'question', topics: ['food'] }) });
  assert.equal(agent.calls.length, 1, 'food: the agent answers from the job facts');
  assert.ok(v.newMessages[0].text.startsWith('हाँ, कैंटीन'));
  assert.equal(v.step, 'shift');
});
