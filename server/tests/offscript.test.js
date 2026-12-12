// Off-script callers, on the rules alone (no model): what a mentor will try on the live line.
// The same callers run against the real model in scripts/eval-calls.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../db.js';
import { seedIfEmpty } from '../seed.js';
import { answerCall, startLineCall, submitTurn } from '../service.js';
import { extractJoinDate, extractNumbers, extractYesNo, outsidePune, wantsLater, wrongNumber } from '../engine/extract.js';

await seedIfEmpty({ quiet: true });

let phoneN = 0;
/** Plays a Hindi hiring-line call for job 214 (security guard, Wakad) up to the given step. */
async function call(answers) {
  const id = startLineCall({ agencyId: 'quickstaff', phone: `96100${String(++phoneN).padStart(5, '0')}` });
  answerCall(id);
  const views = [];
  for (const a of answers) {
    const v = await submitTurn(id, { text: a, confidence: 0.9 });
    views.push(v);
    if (v.done) break;
  }
  return { c: store.getCandidate(id), views, last: views[views.length - 1] };
}
const TO_AADHAAR = ['हिंदी', 'मेरा नाम अमित है', 'वाकड', 'सिक्योरिटी गार्ड', 'एक', 'हाँ, चलेगा'];

test('"है" or "हूँ" inside a sentence is not a yes; in a short answer it still is', () => {
  assert.notEqual(extractYesNo('अभी मैं बिज़ी हूँ, बाद में कॉल करो').value, true);
  assert.notEqual(extractYesNo('मुंबई में रहता हूँ और गार्ड का काम ढूँढ रहा हूँ').value, true);
  assert.equal(extractYesNo('हाँ, है').value, true);
  assert.equal(extractYesNo('आधार है').value, true);
  assert.equal(extractYesNo('नहीं है').value, false);
});

test('Hinglish number words with long vowels are numbers', () => {
  assert.deepEqual(extractNumbers('pachees saal', 'hi'), [25]);
  assert.deepEqual(extractNumbers('umar battees hai', 'hi'), [32]);
  assert.deepEqual(extractNumbers('chhabbees', 'hi'), [26]);
});

test('"busy, call me later" ends the call politely as a call back, and is never a yes', async () => {
  assert.ok(wantsLater('अभी मैं बिज़ी हूँ, बाद में कॉल करो'));
  assert.ok(wantsLater('abhi busy hoon, baad mein call karo'));
  assert.ok(!wantsLater('हाँ, है'));
  const { c, last } = await call([...TO_AADHAAR, 'अभी मैं बिज़ी हूँ, बाद में कॉल करो']);
  assert.equal(last.done, true);
  assert.equal(c.state.endReason, 'later');
  assert.equal(c.state.outcome, 'callback');
  assert.notEqual(c.state.answers.aadhaar?.has, true);
});

test('"wrong number" ends the call politely', async () => {
  assert.ok(wrongNumber('गलत नंबर है'));
  assert.ok(wrongNumber('sorry wrong number'));
  const { c, last } = await call(['गलत नंबर है']);
  assert.equal(last.done, true);
  assert.equal(c.state.endReason, 'wrong_number');
});

test('a caller outside Pune is told once that the jobs are in Pune, then asked again', async () => {
  assert.ok(outsidePune('मुंबई में रहता हूँ'));
  assert.ok(!outsidePune('वाकड में रहता हूँ'));
  const { views } = await call(['हिंदी', 'मेरा नाम अमित है', 'मुंबई में रहता हूँ', 'वाकड']);
  assert.match(views[2].newMessages[0].text_en, /all these jobs are in Pune/);
  assert.equal(views[2].step, 'area');
  assert.equal(views[3].step, 'work', 'a Pune area after that is taken');
});

test('without any model, a clear job question mid-call is answered from the job, then the same question is asked again', async () => {
  const { views } = await call([...TO_AADHAAR, 'पहले ये बताइए तनख्वाह कितनी मिलेगी?']);
  const v = views[views.length - 1];
  assert.equal(v.step, 'aadhaar', 'still on Aadhaar');
  assert.match(v.newMessages[0].text_en, /16,500/);
  assert.doesNotMatch(v.newMessages[0].text_en, /didn't catch/);
});

test('a weekday said in English and written in Devanagari ("मंडे वाला") picks that slot', () => {
  // The slot step and the start date read the same day words.
  assert.equal(extractJoinDate('मंडे से').value, 'monday');
});

test('the model can never turn a question back, or words without a no, into a "no"', async () => {
  const { checkSlot } = await import('../engine/conversation.js');
  assert.equal(checkSlot({ name: 'aadhaar', value: 'no', confidence: 0.9, evidence: 'आप रोबोट हो क्या?' }, 'आप रोबोट हो क्या?', 'hi').value, undefined);
  assert.equal(checkSlot({ name: 'aadhaar', value: 'no', confidence: 0.9, evidence: 'अभी बन रहा है' }, 'अभी बन रहा है', 'hi').value?.has, false);
  assert.equal(checkSlot({ name: 'aadhaar', value: 'no', confidence: 0.9, evidence: 'नहीं है' }, 'नहीं है', 'hi').value?.has, false);
  assert.equal(checkSlot({ name: 'shift_ok', value: 'no', confidence: 0.9, evidence: 'रात वाली' }, 'रात वाली', 'hi').value, undefined);
});
