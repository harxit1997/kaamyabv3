import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, respond, start } from '../engine/interview.js';
import { buildScorecard } from '../engine/scorecard.js';
import { hydrateJob } from '../service.js';
import { JOBS, AGENCY } from '../seed-data.js';

const jobs = JOBS.map((j) => hydrateJob({ ...j, status: 'open' }));
const byId = (id) => jobs.find((j) => j.id === id);

const V3_STEPS = new Set(['other_roles', 'travel', 'terms', 'pool']);
const YES = { hi: 'हाँ', mr: 'हो', en: 'yes' };

function run(jobId, lang, answers, name = 'Test Candidate', v3 = {}) {
  const job = byId(jobId);
  const ctx = { job, jobs, agency: AGENCY };
  let state = createState({ job, lang, name });
  const transcript = [...start(state, ctx).messages];
  const queue = [...answers];
  for (let guard = 0; guard < 80; guard++) {
    // The v3 steps (other roles, travel, terms read-back, pool consent) get a plain answer unless a
    // test scripts them itself through `v3`.
    const auto = V3_STEPS.has(state.step) ? (v3[state.step] ?? (state.step === 'travel' ? '10 km' : YES[state.lang])) : null;
    const a = auto ?? queue.shift();
    if (a === undefined) break;
    const input = typeof a === 'string' ? { text: a, confidence: 0.9 } : a;
    const r = respond(state, input, ctx);
    state = r.state;
    if (r.candidate) transcript.push(r.candidate);
    transcript.push(...r.messages);
    if (r.done) break;
  }
  return { state, transcript, scorecard: buildScorecard(state, job, jobs) };
}

test('Hindi: full fit interview books a slot', () => {
  const { state, transcript } = run('picker-hadapsar', 'hi', [
    'हाँ जी', 'मुंढवा में', 'हाँ चलेगा', 'हाँ है', 'चौबीस साल', 'हाँ सही है',
    'ग्राहक से माफ़ी माँगूँगा और मैनेजर को बताऊँगा', 'एक साल सुपरमार्केट में काम किया',
    'सोलह हज़ार', 'बुधवार से', 'नहीं', 'हाँ',
  ]);
  assert.equal(state.outcome, 'fit');
  assert.equal(state.slot, 'tue 10:00');
  assert.ok(transcript.some((m) => m.kind === 'readback'), 'must-haves were read back');
  assert.ok(transcript[0].text.includes('रिकॉर्ड'), 'greeting says the call is recorded');
});

test('Marathi: candidate picks the second slot', () => {
  const { state } = run('guard-vimannagar', 'mr', [
    'हो', 'येरवडा', 'हो चालेल', 'हो आहे', 'अठ्ठावीस', 'हो बरोबर',
    'नाव विचारणार आणि रजिस्टरमध्ये नोंद करणार', 'दोन वर्षं सोसायटीच्या गेटवर',
    'सतरा हजार', 'सोमवारपासून', 'नाही', 'बुधवार',
  ]);
  assert.equal(state.outcome, 'fit');
  assert.equal(state.slot, 'wed 11:00');
});

test('Hinglish answers work', () => {
  const { state } = run('packer-kharadi', 'hi', [
    'haan ji boliye', 'main Lohegaon mein rehta hoon', 'haan ji chalega', 'haan hai', 'pachis saal', 'haan sahi hai',
    'bubble wrap mein lapet ke rakhunga', 'Amazon warehouse mein do saal', 'solah hazaar', 'parso se', 'nahi', 'doosra wala',
  ]);
  assert.equal(state.outcome, 'fit');
  assert.equal(state.answers.age.value, 25);
  assert.equal(state.slot, 'thu 15:00');
});

test('Marathi-English mix works', () => {
  const { state } = run('picker-wakad', 'mr', [
    'ho, chalel', 'Pimple Saudagar', 'ho', 'ho aahe', 'thirty five', 'ho barobar',
    'customer la sorry mhanun manager la sangen', 'grocery shop madhe teen varsha', '16000', 'Monday pasun', 'nahi', 'ho',
  ]);
  assert.equal(state.outcome, 'fit');
  assert.equal(state.answers.area.key, 'pimplesaudagar');
});

test('Too far away: rematched to a nearer job on the same call', () => {
  const { state, scorecard } = run('picker-hadapsar', 'hi', [
    'हाँ', 'पिंपरी में रहता हूँ', 'हाँ', 'हाँ है', 'छब्बीस', 'हाँ सही', 'हाँ वो चलेगा', 'पंद्रह हज़ार', 'कल से', 'नहीं', 'हाँ',
  ]);
  assert.equal(state.outcome, 'rematched');
  assert.equal(state.rematchJobId, 'picker-wakad');
  assert.equal(state.slot, 'thu 10:00');
  assert.equal(scorecard.met, 3);
});

test('Says no to night shift: offered a day job', () => {
  const { state } = run('picker-hadapsar', 'en', ['Yes', 'Kharadi', "No, I can't do nights", 'Yes', 'Thirty', 'Yes', 'Yes please', '16000', 'next week', 'no', 'yes']);
  assert.equal(state.outcome, 'rematched');
  assert.equal(state.rematchJobId, 'packer-kharadi');
});

test('Under 18 with no other job: not fit, explained kindly', () => {
  const { state, transcript } = run('guard-vimannagar', 'hi', ['हाँ', 'विश्रांतवाडी', 'हाँ', 'हाँ है', 'सत्रह साल', 'हाँ']);
  assert.equal(state.outcome, 'not_fit');
  assert.ok(transcript.some((m) => m.speaker === 'bot' && m.text.includes('18')), 'the reason names the age limit');
  assert.ok(transcript.some((m) => m.step === 'pool'), 'a not-fit caller is still asked about other jobs');
  assert.equal(state.answers.pool.consent, true);
});

test('Role answers never reject: unclear answer goes to review', () => {
  const { state } = run('packer-kharadi', 'en', ['Yes', 'Viman Nagar', 'Yes', 'Yes', '22', 'Yes', 'Hmm', 'Okay', 'I worked at a mall', '15000', 'tomorrow', 'no', 'yes']);
  assert.equal(state.outcome, 'review');
  assert.ok(state.review.some((r) => r.includes('unclear')));
});

test('Talk to a person works at any step, by voice or by button', () => {
  const voice = run('guard-vimannagar', 'mr', ['हो', 'मला माणसाशी बोलायचं आहे']);
  assert.equal(voice.state.outcome, 'review');
  assert.equal(voice.state.human, true);
  const button = run('picker-hadapsar', 'hi', ['हाँ', 'मुंढवा', { action: 'human' }]);
  assert.equal(button.state.outcome, 'review');
});

test('Silence: repeat once, then end as call back (no crash)', () => {
  const { state, transcript } = run('rider-kothrud', 'mr', ['हो', { silence: true }, { silence: true }]);
  assert.equal(state.outcome, 'callback');
  assert.ok(transcript.some((m) => m.key === 'silence_repeat' || m.text.includes('ऐकू')));
});

test('Low confidence: simpler words, then a yes/no fallback', () => {
  const { state, transcript } = run('picker-hadapsar', 'hi', ['हाँ', 'पास में ही', 'वहीं पास में', 'हाँ']);
  assert.equal(state.answers.area.near, true);
  assert.ok(transcript.some((m) => m.key === 'area_simpler'));
  assert.ok(transcript.some((m) => m.key === 'area_yesno'));
});

test('Read-back "no" lets the candidate correct a must-have', () => {
  const { state } = run('picker-hadapsar', 'hi', ['हाँ', 'मुंढवा', 'हाँ', 'हाँ', 'पच्चीस', 'नहीं, उम्र गलत है', 'छब्बीस', 'हाँ सही है']);
  assert.equal(state.answers.age.value, 26);
  assert.equal(state.answers.readbackConfirmed, true);
  assert.equal(state.step, 'q1');
});

test('Quick-reply buttons count as answers', () => {
  const { state } = run('picker-hadapsar', 'mr', [{ action: 'yes' }, 'हडपसर', { action: 'yes' }, { action: 'no' }]);
  assert.equal(state.answers.aadhaar.has, false);
});

// ---- configurable interview slots and working days
const FIT_ANSWERS_HI = ['हाँ', 'मुंढवा', 'हाँ', 'हाँ है', 'चौबीस', 'हाँ सही है', 'माफ़ी माँगूँगा और मैनेजर को बताऊँगा', 'एक साल दुकान में काम किया', 'सोलह हज़ार', 'कल से'];

function runWith(jobPatch, lang, answers) {
  const job = { ...byId('picker-hadapsar'), ...jobPatch };
  const list = jobs.map((j) => (j.id === job.id ? job : j));
  const ctx = { job, jobs: list, agency: AGENCY };
  let state = createState({ job, lang, name: 'Test' });
  const transcript = [...start(state, ctx).messages];
  const queue = [...answers];
  for (let guard = 0; guard < 80; guard++) {
    const a = V3_STEPS.has(state.step) ? (state.step === 'travel' ? '10 km' : YES[state.lang]) : queue.shift();
    if (a === undefined) break;
    const r = respond(state, typeof a === 'string' ? { text: a, confidence: 0.9 } : a, ctx);
    state = r.state;
    transcript.push(...r.messages);
    if (r.done) break;
  }
  return { state, transcript };
}

test('Slots are offered in turn: no, no, yes books the third slot', () => {
  const slots = ['mon 10:00', 'tue 15:00', 'sat 09:30'];
  const { state, transcript } = runWith({ slots }, 'en', ['Yes', 'Hadapsar', 'Yes', 'Yes', '25', 'Yes', 'I would say sorry and check', 'One year in a store', '16000', 'tomorrow', 'no', 'no', 'no', 'yes']);
  assert.equal(state.slot, 'sat 09:30');
  assert.ok(transcript.some((m) => /Saturday, 9:30 am/.test(m.text)), 'third slot is spoken');
});

test('Naming a day picks that slot', () => {
  const { state } = runWith({ slots: ['mon 10:00', 'thu 15:00', 'sat 09:30'] }, 'hi', [...FIT_ANSWERS_HI, 'नहीं', 'गुरुवार ठीक है']);
  assert.equal(state.slot, 'thu 15:00');
});

test('A single slot: "no" means a person arranges another time', () => {
  const { state, transcript } = runWith({ slots: ['wed 11:00'] }, 'en', ['Yes', 'Hadapsar', 'Yes', 'Yes', '25', 'Yes', 'I would say sorry and check', 'One year in a store', '16000', 'tomorrow', 'no', 'no']);
  assert.ok(transcript.some((m) => m.key === 'slot_offer_one'), 'single-slot wording is used');
  assert.equal(state.slot, null);
  assert.ok(state.review.includes('Needs a different interview time'));
});

test('Weekly off answer uses the real working days', () => {
  const { transcript } = runWith({ work_days: ['mon', 'tue', 'wed', 'thu', 'fri'] }, 'mr', ['हो', 'हडपसर', 'हो', 'हो आहे', 'पंचवीस', 'हो बरोबर', 'माफी मागून मॅनेजरला सांगेन', 'दोन वर्षं गोदामात', 'पंधरा हजार', 'उद्या', 'सुट्टी किती दिवस?']);
  const reply = transcript.find((m) => m.key === 'topic_weekly_off' || /सुट्टी/.test(m.text) && /शनिवार/.test(m.text));
  assert.ok(reply && /5 दिवस/.test(reply.text) && /शनिवार आणि रविवार/.test(reply.text), `got: ${reply?.text}`);
});

test('English interview prompts are English', () => {
  const { transcript } = run('rider-kothrud', 'en', ['yes']);
  assert.match(transcript[0].text, /^Hello/);
  assert.match(transcript.at(-1).text, /Where do you live/);
});
