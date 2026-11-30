// "LLM converses, engine decides": validation of the model's TurnResult and how the engine uses it.
// No network: the Sarvam chat call is a stub that returns a fixed TurnResult, and the rest is the
// real pipeline (validateTurn -> respond -> composeReply -> stored turns).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../db.js';
import { seedIfEmpty } from '../seed.js';
import { applyToJob, answerCall, submitTurn, ctxFor } from '../service.js';
import { loginWorker } from '../auth.js';
import { buildTurnContext, checkReply, composeReply, systemPrompt, validateTurn } from '../engine/conversation.js';
import { createState, respond, start } from '../engine/interview.js';

await seedIfEmpty({ quiet: true });
let n = 0;
function newCall(lang = 'hi', jobId = 'picker-hadapsar') {
  const user = loginWorker({ phone: `90000300${String(++n).padStart(2, '0')}`, name: 'Test Worker', lang });
  const id = applyToJob({ jobId, user, lang });
  answerCall(id);
  return id;
}
const T = (over) => ({ intent: 'ANSWER', job_question_topic: null, slots: [], reply_text: '', reply_english: '', ...over });
const model = (data) => async () => ({ ok: true, data, ms: 5 });
const slot = (name, value, evidence, confidence = 0.95) => ({ name, value, confidence, evidence });
const say = async (id, text, data) => submitTurn(id, { text, confidence: 0.9 }, data === undefined ? {} : { converse: model(data) });
const stateOf = (id) => store.getCandidate(id).state;

// ------------------------------------------------------------------ the four checks from the spec

test('a slot whose evidence is not in the transcript is rejected', () => {
  const ctx = ctxFor('picker-hadapsar');
  const state = { ...createState({ job: ctx.job, lang: 'hi', name: 'T' }), step: 'area' };
  const v = validateTurn(T({ slots: [slot('area', 'Hadapsar', 'हडपसर में रहता हूँ')] }), { state, ctx, transcript: 'बस डिपो के पीछे' });
  assert.deepEqual(v.slots, {});
  assert.equal(v.rejected[0].reason, 'evidence not in transcript');
  const low = validateTurn(T({ slots: [slot('area', 'Hadapsar', 'हडपसर', 0.6)] }), { state, ctx, transcript: 'हडपसर' });
  assert.equal(low.rejected[0].reason, 'low confidence');
});

test('"nahi" never becomes "yes"', async () => {
  const ctx = ctxFor('picker-hadapsar');
  const state = { ...createState({ job: ctx.job, lang: 'hi', name: 'T' }), step: 'aadhaar' };
  // The model claims "yes" with evidence from a negative answer: rejected by validation...
  const v = validateTurn(T({ slots: [slot('aadhaar', 'yes', 'आधार नहीं है')] }), { state, ctx, transcript: 'आधार नहीं है' });
  assert.deepEqual(v.slots, {});
  assert.equal(v.rejected[0].reason, 'yes contradicted by a no-word');
  // ...and a "yes" slot for a later step taken from a negative clause is dropped too.
  const ahead = validateTurn(T({ slots: [slot('aadhaar', 'yes', 'aadhaar')] }), { state: { ...state, step: 'area' }, ctx, transcript: 'Hadapsar, aadhaar nahi hai' });
  assert.deepEqual(ahead.slots, {});
  // End to end: the rules heard "nahi", so even a model "yes" leaves aadhaar = no.
  const id = newCall();
  await say(id, 'हाँ जी', T({}));
  await say(id, 'मुंढवा में', T({}));
  await say(id, 'हाँ चलेगा', T({}));
  await say(id, 'nahi, abhi nahi hai', T({ slots: [slot('aadhaar', 'yes', 'abhi')] }));
  assert.equal(stateOf(id).answers.aadhaar.has, false);
});

test('a reply that states a wrong pay figure is replaced by the template', async () => {
  const id = newCall();
  await say(id, 'हाँ जी', T({}));
  await say(id, 'मुंढवा में', T({}));
  const v = await say(id, 'पगार कितना मिलेगा', T({
    intent: 'JOB_QUESTION', job_question_topic: 'pay',
    reply_text: 'तनख्वाह ₹20,000 महीना है। नाइट शिफ्ट चलेगा?', reply_english: 'Pay is 20,000. Is night shift OK?',
  }));
  const said = v.newMessages[0].text;
  assert.ok(!said.includes('20,000') && !said.includes('20000'), said);
  assert.ok(said.includes('16,500'), 'the template answer from the job is spoken');
  assert.equal(stateOf(id).step, 'shift');
});

test('a reply that asks two questions is replaced', async () => {
  const id = newCall();
  await say(id, 'हाँ जी', T({}));
  const v = await say(id, 'मुंढवा में', T({
    slots: [slot('area', 'Mundhwa', 'मुंढवा')],
    reply_text: 'अच्छा, मुंढवा। आपकी उम्र क्या है? नाइट शिफ्ट चलेगा?', reply_english: 'OK. Age? Night shift OK?',
  }));
  const said = v.newMessages[0].text;
  assert.ok(!said.includes('उम्र'), said);
  assert.ok(said.includes('शिफ्ट'), 'the engine asks the shift question');
});

// ------------------------------------------------------------------ the rest of the guardrails

test('reply guardrails: promises, rejections, personal questions, wrong place, wrong shift, script', () => {
  const ctx = ctxFor('picker-hadapsar');
  const job = ctx.job;
  const state = createState({ job, lang: 'hi', name: 'T' });
  const check = (reply, transcript = 'हाँ') => checkReply(reply, { lang: 'hi', job, state, transcript });
  assert.deepEqual(check('ठीक है जी। आप कहाँ रहते हैं?'), []);
  assert.deepEqual(check('ठीक है, आपको night shift ठीक लगेगी?'), [], 'English job words are fine in Hindi');
  for (const bad of ['आपकी नौकरी पक्की है।', 'माफ़ कीजिए, आप फिट नहीं हैं।', 'आपकी शादी हुई है?', 'आपका धर्म क्या है?',
    'काम कोथरूड में है।', 'यह डे शिफ्ट का काम है।', 'बहुत अच्छा जवाब।', 'Okay, where do you live?']) {
    assert.ok(check(bad).length > 0, bad);
  }
  // Whole words only: "वाह" (wow) is banned, "तनख्वाह" (pay) is not.
  assert.deepEqual(check('तनख्वाह ₹16,500 महीना है। क्या नाइट शिफ्ट चलेगी?'), []);
  assert.ok(check('वाह, ठीक है।').length > 0);
  // PF is checked in its own sentence.
  assert.deepEqual(check('हाँ, PF मिलता है। सामान नहीं आया तो आप क्या करेंगे?'), []);
  assert.ok(check('इस नौकरी में PF नहीं है।').includes('wrong PF'));
  assert.ok(check('क्या आप हडपसर याYerवाडा में रहते हैं?').includes('garbled word'));
  // Never claims to be a person.
  for (const lie of ['जी नहीं, मैं इंसान हूँ। क्या आपके पास आधार कार्ड है?', 'नहीं, मैं रोबोट नहीं हूँ।']) assert.ok(check(lie).length > 0, lie);
  assert.ok(checkReply('No, I am a human.', { lang: 'en', job, state, transcript: 'are you a robot' }).length > 0);
  assert.deepEqual(check('मैं Kaamyab हूँ, एक ऑटोमेटेड सहायक। क्या आपके पास आधार कार्ड है?'), []);
  assert.deepEqual(check('काम की जगह डार्क स्टोर, Magarpatta Road, हडपसर में है।'), [], 'places in the job\'s own address are fine');
  assert.ok(check('ठीक है। आप कितने साल की हैं?').length > 0, 'the candidate\'s gender is not assumed');
  // Numbers the candidate said may be repeated back.
  assert.deepEqual(check('अच्छा, चौबीस साल।', 'मैं चौबीस साल का हूँ'), []);
});

// ------------------------------------------------------------------ conversation behaviour

test('a multi-slot answer is captured, and the later step is filled without asking again', async () => {
  const id = newCall();
  await say(id, 'हाँ जी', T({}));
  const v = await say(id, 'हडपसर में रहता हूँ और नाइट शिफ्ट चलेगा', T({
    slots: [slot('area', 'Hadapsar', 'हडपसर'), slot('shift_ok', 'yes', 'नाइट शिफ्ट चलेगा')],
    reply_text: 'अच्छा जी, हडपसर और नाइट शिफ्ट दोनों ठीक। आपके पास आधार कार्ड है?', reply_english: 'OK. Do you have Aadhaar?',
  }));
  const s = stateOf(id);
  assert.equal(s.answers.area.key, 'hadapsar');
  assert.equal(s.answers.shift.ok, true, 'night shift answered ahead of time');
  assert.equal(s.step, 'aadhaar');
  assert.ok(v.newMessages[0].text.includes('आधार'));
});

test('a vague answer: the model\'s clarifying question is spoken and the engine retries', async () => {
  const id = newCall();
  await say(id, 'हाँ जी', T({}));
  const v = await say(id, 'सोलापुर रोड के पास', T({
    intent: 'CLARIFICATION_NEEDED',
    reply_text: 'सोलापुर रोड के पास कौन सा इलाका, हडपसर या वानवडी?', reply_english: 'Which area near Solapur Road?',
  }));
  assert.equal(stateOf(id).step, 'area');
  assert.equal(v.newMessages[0].text, 'सोलापुर रोड के पास कौन सा इलाका, हडपसर या वानवडी?');
});

test('a job question mid-step is answered from the facts, then the same question again', async () => {
  const id = newCall();
  await say(id, 'हाँ जी', T({}));
  await say(id, 'मुंढवा में', T({}));
  const v = await say(id, 'काम क्या है?', T({
    intent: 'JOB_QUESTION', job_question_topic: 'work',
    reply_text: 'काम ऑनलाइन ऑर्डर का सामान शेल्फ से निकालना है। क्या नाइट शिफ्ट चलेगी?', reply_english: 'The work is picking orders. Is night shift OK?',
  }));
  const s = stateOf(id);
  assert.equal(s.step, 'shift');
  assert.equal(s.tries, 0, 'not counted as a missed answer');
  assert.ok(v.newMessages[0].text.startsWith('काम ऑनलाइन'));
  assert.deepEqual(v.newMessages[0].agent, { type: 'answer' });
});

test('"kaam kya hai?" is answered even when the model calls it an answer', async () => {
  const id = newCall();
  await say(id, 'हाँ जी', T({}));
  await say(id, 'मुंढवा में', T({}));
  await say(id, 'हाँ चलेगा', T({}));
  const v = await say(id, 'kaam kya hai?', T({ intent: 'ANSWER', reply_text: 'ठीक है जी। क्या आपके पास आधार कार्ड है?', reply_english: 'OK. Aadhaar?' }));
  assert.equal(stateOf(id).step, 'aadhaar');
  assert.equal(stateOf(id).answers.aadhaar, undefined, 'not recorded as an answer');
  assert.ok(v.newMessages[0].text.startsWith('काम यह है'), v.newMessages[0].text);
});

test('a reply whose question is about something else keeps its statement and asks the engine\'s question', () => {
  const ctx = ctxFor('picker-hadapsar');
  let state = createState({ job: ctx.job, lang: 'hi', name: 'T' });
  start(state, ctx);
  state = respond(state, { text: 'हाँ', confidence: 1 }, ctx).state;
  const turn = validateTurn(T({ slots: [slot('area', 'Mundhwa', 'मुंढवा')], reply_text: 'अच्छा, मुंढवा। आपकी उम्र क्या है?', reply_english: 'OK, Mundhwa. How old are you?' }), { state, ctx, transcript: 'मुंढवा' });
  const result = respond(state, { text: 'मुंढवा', confidence: 0.9, turn }, ctx);
  const out = composeReply(state, result, turn, ctx);
  assert.equal(out.used, 'prefix');
  assert.ok(out.messages[0].text.startsWith('अच्छा, मुंढवा।'));
  assert.ok(out.messages[0].text.includes('शिफ्ट') && !out.messages[0].text.includes('उम्र'));
});

test('role questions are always asked word for word', async () => {
  const id = newCall();
  for (const a of ['हाँ जी', 'मुंढवा में', 'हाँ चलेगा', 'हाँ है']) await say(id, a, T({}));
  await say(id, 'चौबीस साल', T({}));
  const v = await say(id, 'हाँ सही है', T({ reply_text: 'ठीक है। आपने पहले कहाँ काम किया है?', reply_english: 'OK. Where did you work?' }));
  const s = stateOf(id);
  assert.equal(s.step, 'q1');
  assert.ok(v.newMessages[0].text.includes('ऑर्डर'), 'the role question from roles.json');
});

test('a human request ends the call with the template line', async () => {
  const id = newCall();
  await say(id, 'हाँ जी', T({}));
  const v = await say(id, 'मुझे किसी से बात करनी है', T({ intent: 'HUMAN_REQUEST', reply_text: 'ठीक है।', reply_english: 'OK.' }));
  assert.equal(v.done, true);
  assert.equal(store.getCandidate(id).status, 'review');
});

test('"aap robot ho kya?" does not end the call even if the model calls it a human request', async () => {
  const id = newCall();
  await say(id, 'हाँ जी', T({}));
  const v = await say(id, 'aap robot ho kya?', T({ intent: 'HUMAN_REQUEST', reply_text: 'ठीक है।', reply_english: 'OK.' }));
  assert.equal(v.done, false);
  assert.equal(stateOf(id).step, 'area');
});

test('an API failure, 402 or invalid output falls back to the rules silently', async () => {
  for (const converse of [async () => ({ ok: false, reason: 'credits used up (402)', ms: 3 }), model({ nonsense: true }), async () => { throw new Error('boom'); }]) {
    const id = newCall();
    await submitTurn(id, { text: 'हाँ जी', confidence: 1 }, { converse });
    const v = await submitTurn(id, { text: 'मुंढवा में', confidence: 0.9 }, { converse });
    assert.equal(v.step, 'shift', 'the rules understood the area');
  }
});

test('the turn context has the slots, the job facts and the last 8 turns', async () => {
  const id = newCall();
  for (const a of ['हाँ जी', 'मुंढवा में', 'हाँ चलेगा', 'हाँ है', 'चौबीस साल']) await say(id, a, T({}));
  const c = store.getCandidate(id);
  const context = buildTurnContext(c.state, ctxFor(c.job_id), store.listTurns(id));
  assert.equal(context.step, 'readback');
  assert.ok(context.missing.includes('expected_pay') && !context.missing.includes('area'));
  assert.equal(context.filled.area, 'Mundhwa');
  assert.equal(context.facts.pay, 'Rs 16500 per month');
  assert.equal(context.lastTurns.length, 8);
  const sys = systemPrompt(context);
  assert.ok(sys.includes('QuickStaff') && sys.includes('Hindi') && !/\{\w+\}/.test(sys), 'all placeholders filled');
});

test('the model\'s JSON: control characters and the "stopped after a value" repair', async () => {
  const { parseTurnJson } = await import('../providers/sarvam-converse.js');
  assert.equal(parseTurnJson('{"intent":"ANSWER","reply_text":"ठीक है।\nआगे"}').reply_text, 'ठीक है। आगे');
  const cut = '{\n "intent": "JOB_QUESTION",\n "job_question_topic": "pay",\n "slots": [],\n "reply_text": "तनख्वाह ₹16,500 है।"\n\n\n   \n';
  assert.equal(parseTurnJson(cut).intent, 'JOB_QUESTION');
  assert.equal(parseTurnJson('{"intent": "ANSWER", "slots": [{"name": "ar'), null, 'cut mid-value: not repaired');
  assert.equal(parseTurnJson('no json here'), null);
});
