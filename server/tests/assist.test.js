// Guardrails of the conversational assist: the chat model may only fill gaps the rules left,
// may never turn a "no" into a "yes", and its acknowledgement is checked before it is spoken.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, respond, start } from '../engine/interview.js';
import { sanitize, parseJson, withAcknowledgement } from '../engine/assist.js';
import { hydrateJob } from '../service.js';
import { JOBS, AGENCY } from '../seed-data.js';

const jobs = JOBS.map((j) => hydrateJob({ ...j, status: 'open' }));
const job = jobs.find((j) => j.id === 'picker-hadapsar');
const ctx = { job, jobs, agency: AGENCY };

const AI = { intent: 'answer', yes_no: 'unclear', area: null, number: null, join: null, topics: [] };
const ai = (over) => ({ ...AI, ...over });

/** Plays text answers (each optionally with a model reading) from the greeting. */
function play(steps, lang = 'hi') {
  let state = createState({ job, lang, name: 'Test' });
  start(state, ctx);
  let last = null;
  for (const [text, reading] of steps) {
    last = respond(state, { text, confidence: 0.9, ai: reading }, ctx);
    state = last.state;
  }
  return { state, last };
}

test('a "no" the rules heard is never overridden by the model', () => {
  const { state } = play([['हाँ जी'], ['मुंढवा में'], ['नहीं, रात में नहीं', ai({ yes_no: 'yes' })]]);
  assert.equal(state.answers.shift.ok, false);
});

test('a "yes... no" mix stays unclear even if the model says yes', () => {
  const { state, last } = play([['हाँ जी'], ['मुंढवा में'], ['हाँ... नहीं', ai({ yes_no: 'yes' })]]);
  assert.equal(state.step, 'shift', 'asks the shift question again');
  assert.equal(state.answers.shift, undefined);
  assert.equal(last.state.mode, 'simpler');
});

test('the model fills a yes the rules could not hear', () => {
  const { state } = play([['हाँ जी'], ['मुंढवा में'], ['रात की ड्यूटी कर लूंगा', ai({ yes_no: 'yes' })]]);
  assert.equal(state.answers.shift.ok, true);
  assert.equal(state.step, 'aadhaar');
});

test('the model can name an area from a landmark, but only a known area key', () => {
  const ok = play([['हाँ जी'], ['बस डिपो के पीछे रहता हूँ', ai({ area: 'hadapsar' })]]);
  assert.equal(ok.state.answers.area.key, 'hadapsar');
  const bad = play([['हाँ जी'], ['बस डिपो के पीछे रहता हूँ', ai({ area: 'mumbai' })]]);
  assert.equal(bad.state.step, 'area', 'unknown key is ignored and the question is asked again');
});

test('numbers from the model are range-checked', () => {
  const base = [['हाँ जी'], ['मुंढवा में'], ['हाँ चलेगा'], ['हाँ है']];
  const ok = play([...base, ['पिछले महीने पूरे हुए', ai({ number: 24 })]]);
  assert.equal(ok.state.answers.age.value, 24);
  const silly = play([...base, ['बहुत साल', ai({ number: 240 })]]);
  assert.equal(silly.state.step, 'age');
  assert.equal(silly.state.answers.age, undefined);
});

test('a question mid-step gets the scripted answer and the same question again, up to 3 times', () => {
  let r = play([['हाँ जी'], ['मुंढवा में'], ['पगार कितना मिलेगा', ai({ intent: 'question', topics: ['pay'] })]]);
  assert.equal(r.state.step, 'shift');
  assert.equal(r.state.mode, 'ask', 'not counted as a missed answer');
  assert.ok(r.last.messages[0].text.includes('₹'), 'pay answer comes from the job, not the model');
  assert.ok(r.state.answers.topics.includes('pay'));
  let state = r.state;
  for (let i = 0; i < 3; i++) state = respond(state, { text: 'और खाना मिलेगा क्या', confidence: 0.9, ai: ai({ intent: 'question', topics: ['food'] }) }, ctx).state;
  assert.equal(state.asides, 3);
  assert.equal(state.mode, 'simpler', 'after 3 asides the normal retry ladder takes over');
});

test('off-topic talk is steered back without a miss', () => {
  const { state, last } = play([['हाँ जी'], ['आज बहुत गर्मी है', ai({ intent: 'offtopic' })]]);
  assert.equal(state.step, 'area');
  assert.equal(state.tries, 0);
  assert.ok(last.messages[0].text.includes('इंटरव्यू'));
});

test('buttons ignore the model reading', () => {
  let state = createState({ job, lang: 'hi', name: 'Test' });
  state = respond(state, { action: 'yes' }, ctx).state;
  state = respond(state, { text: 'मुंढवा', confidence: 0.9 }, ctx).state;
  const r = respond(state, { action: 'no', ai: ai({ yes_no: 'yes' }) }, ctx);
  assert.equal(r.state.answers.shift.ok, false);
});

test('sanitize drops bad fields and unsafe acknowledgements', () => {
  const out = sanitize({ intent: 'hack', yes_no: 'maybe', area: 'delhi', number: 3.5, join: 'someday', topics: ['pay', 'salary'], reply: 'अच्छा, ठीक है।', reply_en: 'Okay, fine.' }, 'hi');
  assert.deepEqual(out.ai, { intent: 'unclear', yes_no: 'unclear', area: null, number: null, join: null, topics: ['pay'] });
  assert.equal(out.reply, 'अच्छा, ठीक है।');
  for (const reply of ['आपका सिलेक्शन पक्का है।', 'Okay fine', 'अच्छा, 16000 ठीक है।', 'क्या आप तैयार हैं?', 'जी, आपने बहुत अच्छा जवाब दिया।', 'ठीक है, समझ गया।']) {
    assert.equal(sanitize({ reply, reply_en: 'Okay.' }, 'hi').reply, null, reply);
  }
  assert.equal(sanitize({ reply: 'Great, you are selected.', reply_en: 'x' }, 'en').reply, null);
  assert.equal(parseJson('```json\n{"intent":"answer"}\n```').intent, 'answer');
  assert.equal(parseJson('not json'), null);
});

test('the acknowledgement is added only when the engine moved on and agrees with the model', () => {
  const s0 = play([['हाँ जी']]).state;
  const out = { ai: ai({ area: 'mundhwa' }), reply: 'अच्छा, मुंढवा से हैं।', reply_en: 'I see, from Mundhwa.' };
  const moved = respond(s0, { text: 'मुंढवा में', confidence: 0.9, ai: out.ai }, ctx);
  assert.ok(withAcknowledgement(s0, moved, out)[0].text.startsWith('अच्छा, मुंढवा से हैं।'));
  const disagree = { ...out, ai: ai({ area: 'kharadi' }) };
  assert.equal(withAcknowledgement(s0, moved, disagree), moved.messages, 'model heard another area: no acknowledgement');
  const stuck = respond(s0, { text: 'पता नहीं', confidence: 0.9 }, ctx);
  assert.equal(withAcknowledgement(s0, stuck, out), stuck.messages, 'not understood: scripted retry only');
});

test('"that\'s all I wanted to ask" ends the questions instead of being noted as a question', () => {
  const base = [['हाँ जी'], ['मुंढवा में'], ['हाँ चलेगा'], ['हाँ है'], ['चौबीस साल'], ['हाँ सही है'],
    ['ग्राहक से माफ़ी माँगूँगा और मैनेजर को बताऊँगा'], ['एक साल सुपरमार्केट में काम किया'], ['सोलह हज़ार'], ['बुधवार से']];
  const { state } = play([...base, ['बस इतना ही पूछना था', ai({ intent: 'answer' })]]);
  assert.equal(state.step, 'slot');
  assert.deepEqual(state.answers.otherQuestions, []);
});

test('role answers never get a comment from the model', () => {
  const s = play([['हाँ जी'], ['मुंढवा में'], ['हाँ चलेगा'], ['हाँ है'], ['चौबीस साल'], ['हाँ सही है']]).state;
  assert.equal(s.step, 'q1');
  const r = respond(s, { text: 'ग्राहक से माफ़ी माँगूँगा और मैनेजर को बताऊँगा', confidence: 0.9 }, ctx);
  const out = { ai: AI, reply: 'जी, ठीक है।', reply_en: 'Okay.' };
  assert.equal(withAcknowledgement(s, r, out), r.messages);
});
