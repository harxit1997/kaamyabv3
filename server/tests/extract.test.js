import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractYesNo, extractNumbers, extractAge, extractPay, extractArea, extractJoinDate,
  wantsHuman, wantsRepeat, extractTopics, extractCorrectionTarget,
} from '../engine/extract.js';

const yes = (t) => assert.equal(extractYesNo(t).value, true, `expected YES for "${t}"`);
const no = (t) => assert.equal(extractYesNo(t).value, false, `expected NO for "${t}"`);
const notYes = (t) => assert.notEqual(extractYesNo(t).value, true, `"${t}" must never be YES`);

test('yes in Hindi, Marathi, English and mixes', () => {
  for (const t of ['हाँ जी', 'हां, चलेगा', 'haan ji chalega', 'ji haan', 'हो', 'होय, चालेल', 'ho chalel', 'yes', 'Yes, sure', 'okay', 'बरोबर', 'हाँ, आधार कार्ड है', 'theek hai', 'Yes, no problem', 'koi dikkat nahi', 'काही हरकत नाही', 'ठीक आहे']) yes(t);
});

test('no in Hindi, Marathi, English and mixes', () => {
  for (const t of ['नहीं', 'नहीं चलेगा', 'nahi', 'ji nahi', 'नाही', 'नको', 'nahi jamnar', 'No', "No, I can't do nights", 'I dont have it', 'मेरे पास आधार नहीं है', 'ठीक नहीं है', 'आधार नाही आहे', 'na']) no(t);
});

test('a "no" is never recorded as "yes"', () => {
  for (const t of ['हाँ... नहीं', 'haan nahi', 'yes no', 'हो पण नाही', 'okay nahi', 'not okay', 'theek nahi', 'chalega nahi', "I don't think so", 'nahi ho payega']) notYes(t);
});

test('unclear answers return null', () => {
  assert.equal(extractYesNo('').value, null);
  assert.equal(extractYesNo('मुझे पता नहीं क्या').value, false); // contains a negative: never yes
  assert.equal(extractYesNo('Bommanahalli').value, null);
});

test('numbers in digits and words', () => {
  assert.deepEqual(extractNumbers('चौबीस साल', 'hi'), [24]);
  assert.deepEqual(extractNumbers('पंचवीस वर्षं', 'mr'), [25]);
  assert.deepEqual(extractNumbers('twenty six', 'en'), [26]);
  assert.deepEqual(extractNumbers('१८ साल', 'hi'), [18]);
  assert.deepEqual(extractNumbers('15,000 rupees', 'en'), [15000]);
  assert.deepEqual(extractNumbers('पंधरा हजार', 'mr'), [15000]);
  assert.deepEqual(extractNumbers('solah hazaar', 'hi'), [16000]);
  assert.deepEqual(extractNumbers('15k', 'en'), [15000]);
  assert.deepEqual(extractNumbers('dedh lakh', 'hi'), [150000]);
});

test('Hindi "तेरा" (your) is not 13 in a Hindi call, but is 13 in Marathi', () => {
  assert.deepEqual(extractNumbers('तेरा नाम', 'hi'), []);
  assert.deepEqual(extractNumbers('तेरा', 'mr'), [13]);
});

test('age', () => {
  assert.equal(extractAge('मैं 24 साल का हूँ', 'hi').value, 24);
  assert.equal(extractAge('माझं वय बत्तीस आहे', 'mr').value, 32);
  assert.equal(extractAge("I'm twenty two", 'en').value, 22);
  assert.equal(extractAge('सत्रह साल', 'hi').value, 17);
  assert.equal(extractAge('पता नहीं', 'hi').value, null);
  assert.ok(extractAge('24 ya 25', 'hi').confidence < 0.55, 'two numbers -> low confidence');
});

test('pay', () => {
  assert.equal(extractPay('सोलह हज़ार', 'hi').value, 16000);
  assert.equal(extractPay('around eighteen thousand', 'en').value, 18000);
  assert.equal(extractPay('चौदा हजार', 'mr').value, 14000);
  assert.equal(extractPay('pandrah', 'hi').value, 15000);
});

test('Pune areas, fuzzy and in both scripts', () => {
  assert.equal(extractArea('मुंढवा में, मगरपट्टा के पास').value, 'mundhwa');
  assert.equal(extractArea('धानोरीत राहते').value, 'dhanori');
  assert.equal(extractArea('हडपसरमध्ये').value, 'hadapsar');
  assert.equal(extractArea('main Lohegaon mein rehta hoon').value, 'lohegaon');
  assert.equal(extractArea('I stay in Karve Nagar').value, 'karvenagar');
  assert.equal(extractArea('पिंपळे सौदागर').value, 'pimplesaudagar');
  assert.equal(extractArea('विमान नगर').value, 'vimannagar');
  assert.equal(extractArea('vimannagar').value, 'vimannagar');
  assert.equal(extractArea('Hadpsar').value, 'hadapsar', 'misheard spelling still matches');
  assert.equal(extractArea('जवळच राहतो').value, null);
});

test('joining dates', () => {
  assert.equal(extractJoinDate('कल से').value, 'tomorrow');
  assert.equal(extractJoinDate('उद्यापासून').value, 'tomorrow');
  assert.equal(extractJoinDate('परवा').value, 'dayafter');
  assert.equal(extractJoinDate('सोमवार से').value, 'monday');
  assert.equal(extractJoinDate('मंगळवारी').value, 'tuesday');
  assert.equal(extractJoinDate('From Monday').value, 'monday');
  assert.equal(extractJoinDate('लगेच').value, 'immediately');
  assert.equal(extractJoinDate('agle hafte').value, 'nextweek');
  assert.equal(extractJoinDate('5 तारीख').value, 'date:5');
});

test('talk to a person, in every language', () => {
  for (const t of ['इंसान से बात करनी है', 'insaan se baat karao', 'मला माणसाशी बोलायचं आहे', 'manasashi bolaycha', 'Can I talk to a person?', 'speak to a human']) assert.ok(wantsHuman(t), t);
  assert.ok(!wantsHuman('I would tell the store manager'), 'mentioning a manager is not a request');
  assert.ok(!wantsHuman('स्टोर मैनेजर को बताऊँगा'));
});

test('repeat requests', () => {
  for (const t of ['फिर से बोलिए', 'पुन्हा सांगा', 'sorry?', 'kya bola']) assert.ok(wantsRepeat(t), t);
  assert.ok(!wantsRepeat('हाँ जी चलेगा'));
});

test('candidate question topics and read-back corrections', () => {
  assert.deepEqual(extractTopics('PF मिलेगा? और हफ्ते में छुट्टी?').sort(), ['pf', 'weekly_off']);
  assert.deepEqual(extractTopics('पगार कधी मिळेल?'), ['pay']);
  assert.deepEqual(extractTopics('नहीं, बस इतना ही'), [], '"बस" here means "that is all", not a bus');
  assert.equal(extractCorrectionTarget('उम्र गलत है'), 'age');
  assert.equal(extractCorrectionTarget('शिफ्ट चुकीची आहे'), 'shift');
});

test('a question about the job is not a "yes" (soft words like "है" inside a question)', () => {
  for (const q of ['काम क्या है?', 'kaam kya hai', 'पगार किती आहे?', 'what is the timing, okay?']) {
    assert.equal(extractYesNo(q).value, null, q);
  }
  assert.equal(extractYesNo('हाँ, काम क्या है?').value, true, 'a clear haan still counts');
  for (const q of ['aap robot ho kya?', 'आप कैसे हो?', 'kaise ho']) assert.equal(extractYesNo(q).value, null, q);
  assert.equal(extractYesNo('हो').value, true, 'Marathi "ho" alone is yes');
  assert.equal(extractYesNo('हो, आहे').value, true);
  assert.equal(extractYesNo('ठीक है').value, true);
});

test('"no other question" / "nothing else" is not a request for another job', async () => {
  const { extractJobChange, aboutQuestions } = await import('../engine/extract.js');
  for (const t of ['नहीं और कोई सवाल नहीं है', 'कुछ और नहीं', 'no other questions', 'koi aur sawal nahi', 'और कोई प्रश्न नाही']) assert.equal(extractJobChange(t), null, t);
  for (const t of ['कोई और काम', 'और कोई नौकरी है', 'any other job', 'कुछ और काम चाहिए', 'something else']) assert.equal(extractJobChange(t)?.other, 'strong', t);
  assert.equal(aboutQuestions('नहीं और कोई सवाल नहीं है'), true);
  assert.equal(aboutQuestions('कोई और काम'), false);
});
