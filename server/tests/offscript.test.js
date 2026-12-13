// Off-script callers, on the rules alone (no model): what a mentor will try on the live line.
// The same callers run against the real model in scripts/eval-calls.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../db.js';
import { seedIfEmpty } from '../seed.js';
import { answerCall, startLineCall, submitTurn } from '../service.js';
import { extractArea, extractJoinDate, extractNumbers, extractYesNo, outsidePune, wantsLater, wrongNumber } from '../engine/extract.js';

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
  assert.match(views[2].newMessages[0].text_en, /no job there right now\. All our jobs are in Pune/);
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

// ---- going back: the two live calls of 12 Dec
test('a name corrected later in the call replaces the first one, and is not taken as the work', async () => {
  const { c, views } = await call(['हिंदी', 'हर्षद।', 'हेंजेवाड़ी।', 'मेरा नाम हर्षित है, हर्षित।']);
  assert.equal(c.name, 'Harshit', 'the name in Latin letters, never a translation');
  assert.equal(c.state.name, 'हर्षित', 'spoken as they said it');
  assert.equal(views[3].step, 'work', 'asks the work again');
  assert.equal(c.state.answers.wantedWork, undefined);
});

test('work we have no job for ("मैं सॉफ्टवेयर इंजीनियर हूँ") is saved in their words, not read as a yes', async () => {
  const { c } = await call(['हिंदी', 'हर्षित', 'हिंजवडी', 'मैं सॉफ्टवेयर इंजीनियर हूँ']);
  assert.match(c.state.answers.wantedWork?.text || '', /सॉफ्टवेयर/);
});

test('asking about a job in the list reads that job and asks if they want it; a yes picks it', async () => {
  const { c, views } = await call(['हिंदी', 'हर्षित', 'वाकड', 'कोई भी काम', 'बैंक्वेट्स वाले का अच्छे से बताइए क्या करना होगा उसमें।', 'हाँ, वो चाहिए']);
  assert.match(views[4].newMessages[0].text_en, /Banquet server in Wakad\. The work: .*Do you want this job\?/);
  assert.equal(views[4].step, 'pick');
  assert.ok(!c.state.noJob, 'never dropped to the general questions');
  assert.equal(c.state.jobId, 'job-221');
});

test('after hearing a job, "no" reads the list again instead of ending the job search', async () => {
  const { views } = await call(['हिंदी', 'हर्षित', 'वाकड', 'कोई भी काम', 'पहले वाले में क्या करना है?', 'नहीं, ये नहीं']);
  assert.equal(views[5].step, 'pick');
  assert.match(views[5].newMessages[0].text_en, /There are \d jobs for you: .*Which one do you want\?/);
});

test('a new area said while choosing a job reads the jobs again for that area', async () => {
  const { c, views } = await call(['हिंदी', 'अमित', 'वाकड', 'सिक्योरिटी गार्ड', 'नहीं, मैं हडपसर में रहता हूँ']);
  assert.equal(c.state.answers.area.key, 'hadapsar');
  assert.match(views[4].newMessages[0].text_en, /you live in Hadapsar/i);
  assert.equal(views[4].step, 'pick');
});

test('an age corrected later is changed, and the question they were on is asked again', async () => {
  const { c, views } = await call([...TO_AADHAAR, 'हाँ, है', 'बत्तीस साल', 'हाँ, सब ठीक है', 'मेरी उम्र बत्तीस नहीं, अट्ठाईस है']);
  assert.equal(c.state.answers.age.value, 28);
  assert.equal(views[views.length - 1].step, views[views.length - 2].step, 'same question again');
});

// ---- callers who wanted none of the open jobs, on the agency's screens and in the network
test('a caller who wants none of the jobs is listed for the agency, with what they told us', async () => {
  const agency = await import('../agency.js');
  const net = await import('../network.js');
  const { c } = await call(['हिंदी', 'राहुल', 'वाकड', 'कुक का काम चाहिए', 'नहीं', 'पाँच साल होटल में कुक था', 'हाँ', 'तीस', 'अठारह हज़ार', 'कल से', 'हाँ', 'पोस्टर पे']);
  assert.equal(c.state.general, true);
  const rows = agency.otherWorkCallers('quickstaff');
  const row = rows.find((r) => r.id === c.id);
  assert.ok(row, 'listed under Want other work');
  assert.ok(row.experience && row.aadhaar === true && row.age === 30, JSON.stringify(row));
  assert.equal(agency.today('quickstaff').otherWorkCount, rows.length);
  // Callers view: flagged "no" for a listed job, with their profile; a job caller is flagged "yes".
  const all = agency.allCallers('quickstaff');
  const mine = all.find((r) => r.id === c.id);
  assert.equal(mine.listed, false);
  assert.equal(mine.status, 'Wanted other work');
  assert.ok(mine.profile?.experience);
  assert.ok(all.some((r) => r.listed === true && r.job));
  assert.ok(!all.some((r) => r.id && store.getCandidate(r.id)?.lead_request_id), 'only calls to the hiring line');
  const sc = agency.scorecard('quickstaff', c.id);
  assert.ok(sc.general, 'their page shows the profile, not fit and intent');
  // In the network: other agencies and shops can find them, never this agency's own leads.
  const w = net.workerByPhone(c.phone);
  assert.ok(w?.roles?.includes('cook'), JSON.stringify(w?.roles));
  assert.ok(!net.tradeLeads('quickstaff').workers.some((l) => l.id === w.id), 'not in its own Kaamyab leads');
  assert.ok(net.tradeLeads('securserve').workers.some((l) => l.id === w.id), 'another agency sees them');
  assert.ok(net.tradeLeads('securserve', { shop: true }).workers.some((l) => l.id === w.id), 'a shop sees them');
});

test('area: "मैं वाकड़ नहीं, हिंजेवाड़ी में रहता हूँ" means Hinjewadi, not Wakad', () => {
  assert.equal(extractArea('मैं वाकड़ नहीं, हिंजेवाड़ी में रहता हूँ').value, 'hinjewadi');
  assert.equal(extractArea('not wakad, I live in baner').value, 'baner');
  assert.equal(extractArea('वाकड़ में रहता हूँ').value, 'wakad');
});
