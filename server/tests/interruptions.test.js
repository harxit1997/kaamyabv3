// A caller who does not follow the script: asks for another language before the list is read,
// switches language mid-call, asks things that are not about the job, or lives far from every job.
// The call answers from fixed facts or says it will ask and call back, then asks the question
// it was on again. It never makes an answer up.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedIfEmpty } from '../seed.js';
import { ctxFor } from '../service.js';
import { createState, respond, start } from '../engine/interview.js';

await seedIfEmpty({ quiet: true });

const CTX = ctxFor('', 'quickstaff');

function play(answers, { ctx = CTX, lang } = {}) {
  const first = start(createState({ job: null, lang, flow: 'line' }), ctx);
  let s = first.state;
  const said = [...first.messages];
  for (const a of answers) {
    const r = respond(s, { text: a, confidence: 0.9, at: 1000 }, ctx);
    s = r.state;
    said.push(...r.messages);
  }
  return { s, said, last: said[said.length - 1] };
}

const DEVANAGARI = /[ऀ-ॿ]/;

test('the call starts in Hindi and asks for the language by name, with no numbers', () => {
  const { s, last } = play([]);
  assert.equal(s.lang, 'hi');
  assert.match(last.text, /^नमस्ते/);
  assert.match(last.text, /हिंदी, मराठी या इंग्लिश/);
  assert.doesNotMatch(last.text, /\d/);
});

test('Punjabi before anything else: a one-line sorry in Hindi, then the language again; "Hindi" then stays Hindi', () => {
  const p = play(['Punjabi mein baat kar sakte ho?']);
  assert.equal(p.s.step, 'language');
  assert.equal(p.s.lang, 'hi');
  assert.match(p.last.text, /माफ़ कीजिए, मैं सिर्फ़ हिंदी, मराठी और इंग्लिश बोल सकती हूँ/);
  assert.doesNotMatch(p.last.text, /नमस्ते/, 'not the whole greeting again');
  const h = play(['Punjabi mein baat kar sakte ho?', 'हिंदी में बात करो', 'रमेश']);
  assert.equal(h.s.lang, 'hi');
  assert.equal(h.s.name, 'रमेश');
  assert.equal(h.s.step, 'area');
  assert.match(h.last.text, /आप कहाँ रहते हैं/);
});

test('"Hindi" said where the name was asked switches nothing and is never taken as the name', () => {
  const { s, last } = play(['मराठी', 'हिंदी में बोलिए']);
  assert.equal(s.lang, 'hi');
  assert.equal(s.step, 'name');
  assert.equal(s.name, '');
  assert.match(last.text, /ठीक है, हिंदी में बात करते हैं। आपका नाम क्या है\?/);
});

test('switching language mid-call: the question they were on is asked again in the new language, and the call stays in it', () => {
  const mid = play(['हिंदी', 'रमेश', 'मराठीत बोला']);
  assert.equal(mid.s.lang, 'mr');
  assert.equal(mid.s.step, 'area');
  assert.match(mid.last.text, /ठीक आहे, मराठीत बोलूया\. तुम्ही कुठे राहता/);
  const next = play(['हिंदी', 'रमेश', 'मराठीत बोला', 'वाकड']);
  assert.equal(next.s.lang, 'mr');
  assert.equal(next.s.answers.area.key, 'wakad');
  assert.match(next.last.text, /नोकऱ्या|काम/);
  const en = play(['हिंदी', 'रमेश', 'वाकड', 'English please']);
  assert.equal(en.s.lang, 'en');
  assert.doesNotMatch(en.last.text, DEVANAGARI);
});

test('"Hindi nahi aati" with no other language named asks which one', () => {
  const { s, last } = play(['Hindi nahi aati']);
  assert.equal(s.lang, 'hi');
  assert.match(last.text, /हिंदी, मराठी या इंग्लिश, किसमें बात करें/);
  const en = play(['English', 'English nahi aati']);
  assert.equal(en.s.lang, 'hi', 'turned down English: back to Hindi');
});

test('a language the call does not speak, asked mid-job, gets the sorry and the same question again', () => {
  const { s: atShift } = play(['हिंदी', 'रमेश', 'वाकड', 'सिक्योरिटी', 'वाकड वाली']);
  const step = atShift.step;
  assert.ok(atShift.jobId, 'a job was picked');
  const r = respond(atShift, { text: 'गुजराती आती है आपको?', confidence: 0.9 }, CTX);
  assert.equal(r.state.step, step);
  assert.equal(r.state.lang, 'hi');
  assert.match(r.messages[0].text, /सिर्फ़ हिंदी, मराठी और इंग्लिश/);
  assert.ok(r.messages[0].fixed, 'said as written, not reworded by the model');
});

test('"are you a robot?" at the name question is answered, and is never saved as the name', () => {
  const { s, last } = play(['हिंदी', 'आप रोबोट हो क्या?']);
  assert.equal(s.step, 'name');
  assert.equal(s.name, '');
  assert.match(last.text, /ऑटोमैटिक असिस्टेंट.*आपका नाम क्या है\?/);
});

test('"is there a fee?" anywhere: Kaamyab never asks for money, then the same question', () => {
  const { s, last } = play(['हिंदी', 'रमेश', 'पैसे देने पड़ेंगे क्या?']);
  assert.equal(s.step, 'area');
  assert.match(last.text, /कभी पैसे नहीं माँगते.*आप कहाँ रहते हैं/);
});

test('a question with no fixed answer: "I don\'t have that, I will ask and call you back", noted for the agency', () => {
  const { s, last } = play(['हिंदी', 'रमेश', 'आपकी कंपनी कितने साल पुरानी है?']);
  assert.equal(s.step, 'area');
  assert.match(last.text, /इसकी जानकारी अभी मेरे पास नहीं है.*बाद में कॉल करूँगी.*आप कहाँ रहते हैं/);
  assert.ok(s.answers.otherQuestions.includes('आपकी कंपनी कितने साल पुरानी है?'));
});

test('before a job is picked, "how much is the pay?" says it depends on the job; "which jobs?" names the open kinds', () => {
  const pay = play(['हिंदी', 'रमेश', 'सैलरी कितनी है?']);
  assert.match(pay.last.text, /हर नौकरी में अलग है/);
  assert.equal(pay.s.step, 'area');
  const jobs = play(['हिंदी', 'रमेश', 'कौन सी नौकरी है?']);
  assert.match(jobs.last.text, /अभी .* की नौकरियाँ हैं।/);
  assert.equal(jobs.s.step, 'area');
});

test('the job list names each job and never asks for a number', () => {
  const { s, last } = play(['हिंदी', 'रमेश', 'वाकड', 'कोई भी काम']);
  assert.equal(s.step, 'pick');
  assert.match(last.text, /कौन सी नौकरी चाहिए\?/);
  assert.doesNotMatch(last.text, /नंबर|\b[123]:/);
});

test('an area far from every open job: sorry, no jobs near you, we will call when one comes up', () => {
  const ctx = { ...CTX, jobs: CTX.jobs.filter((j) => j.id === 'job-216') }; // Chakan only
  const { s, said } = play(['हिंदी', 'रमेश', 'हडपसर'], { ctx });
  const text = said.map((m) => m.text).join(' ');
  assert.match(text, /अभी हडपसर के पास कोई नौकरी नहीं है। नौकरी आते ही हम आपको कॉल करेंगे/);
  assert.equal(s.jobId, null);
  assert.ok(s.general, 'their details are noted for the network');
  assert.equal(s.step, 'g_work');
  const near = play(['हिंदी', 'रमेश', 'चाकण'], { ctx });
  assert.notEqual(near.s.step, 'g_work');
});

test('picking from the list by name: work and area together win over a job that only shares the area', () => {
  const { s, last } = play(['हिंदी', 'रमेश', 'वाकड', 'कोई भी काम', 'वाकड वाली सिक्योरिटी']);
  assert.equal(CTX.jobs.find((j) => j.id === s.jobId)?.role_key, 'security_guard', last.text);
  const byWork = play(['हिंदी', 'रमेश', 'वाकड', 'कोई भी काम', 'हाउसकीपिंग']);
  assert.equal(CTX.jobs.find((j) => j.id === byWork.s.jobId)?.role_key, 'housekeeping');
});

test('a place outside Pune: sorry, no job there; still outside (or no): we will call when one comes up', () => {
  const once = play(['हिंदी', 'रमेश', 'मैं नाशिक में रहता हूँ']);
  assert.equal(once.s.step, 'area');
  assert.match(once.last.text, /वहाँ अभी कोई नौकरी नहीं है। सारी नौकरियाँ पुणे में हैं/);
  const twice = play(['हिंदी', 'रमेश', 'मैं नाशिक में रहता हूँ', 'नहीं, नाशिक में ही']);
  assert.match(twice.said.map((m) => m.text).join(' '), /नौकरी आते ही हम आपको कॉल करेंगे/);
  assert.ok(twice.s.general);
  assert.equal(twice.s.jobId, null);
  const moves = play(['हिंदी', 'रमेश', 'मैं नाशिक में रहता हूँ', 'वाकड']);
  assert.equal(moves.s.answers.area.key, 'wakad', 'a Pune area after all: the jobs are read as usual');
});

// ---- second test call (13 Dec): Rishi became "Sage", "Okay" became a name, a job question at the
// language got "I don't have that", Koramangala was read the Pune jobs.

test('a name is kept as said and written in Latin letters, never translated (ऋषि is Rishi, not Sage)', () => {
  const { s, last } = play(['हिंदी', 'ऋषि।']);
  assert.equal(s.name, 'ऋषि');
  assert.equal(s.answers.name.value, 'Rishi');
  assert.doesNotMatch(last.text, /Sage/);
  const said = play(['हिंदी', 'मेरा नाम संतोष पवार है']);
  assert.equal(said.s.answers.name.value, 'Santosh Pavar');
});

test('"okay", "haan ji" or a question at the name question are not a name', () => {
  for (const t of ['ओके', 'Okay', 'हाँ जी', 'आप कौन हो?']) {
    const { s } = play(['हिंदी', t]);
    assert.equal(s.name, '', t);
    assert.equal(s.step, 'name', t);
  }
});

test('the greeting is short so the caller can cut in; the recording and no-money line follows the language', () => {
  const { said } = play(['हिंदी']);
  assert.doesNotMatch(said[0].text, /रिकॉर्ड|पैसे/);
  assert.match(said[1].text, /^ठीक है, हिंदी में बात करते हैं। यह कॉल रिकॉर्ड हो रही है। कामयाब कभी पैसे नहीं माँगता, एक रुपया भी नहीं। आपका नाम क्या है\?/);
  const again = play(['हिंदी', 'क्या?']);
  assert.doesNotMatch(again.last.text, /रिकॉर्ड/, 'said once');
});

test('"any security jobs?" before even the language: the security jobs from the records, then the language again', () => {
  for (const q of ['कोई सिक्योरिटी की जॉब है क्या?', 'Are there any security jobs available?']) {
    const { s, last } = play([q]);
    assert.equal(s.step, 'language');
    assert.match(last.text, /सिक्योरिटी की \d नौकरियाँ हैं: .*वाकड में सिक्योरिटी गार्ड, 16,500 रुपये महीना, नाइट शिफ्ट/, q);
    assert.match(last.text, /हिंदी, मराठी या इंग्लिश\? भाषा का नाम बोलिए।$/);
  }
});

test('"how many jobs in total?" and "which jobs in Wakad?" are answered from the open jobs', () => {
  const open = CTX.jobs.filter((j) => j.status === 'open' && !j.private).length;
  const total = play(['आपके पास कितनी जॉब्स हैं टोटल?']);
  assert.match(total.last.text, new RegExp(`अभी ${open} नौकरियाँ खुली हैं`));
  const wakad = play(['हिंदी', 'ऋषि', 'वाकड में कौन सी नौकरी है?']);
  assert.match(wakad.last.text, /^वाकड में \d नौकरियाँ हैं: /);
  assert.equal(wakad.s.step, 'area', 'then the question they were on');
  const none = play(['हिंदी', 'ऋषि', 'खराडी में सिक्योरिटी की नौकरी है?']);
  assert.match(none.last.text, /^खराडी में अभी सिक्योरिटी की नौकरी नहीं है। सिक्योरिटी की/);
});

test('a question about one job\'s facts before picking it is answered from that job', () => {
  const { last } = play(['हिंदी', 'ऋषि', 'बाउंसर वाली नौकरी में खाना मिलेगा क्या?']);
  assert.match(last.text, /बाउंसर की नौकरी: .*खाना/);
});

test('Kannada (any spelling) is a language the call does not speak', () => {
  const { last } = play(['कन्नडा सीख के आओगे?']);
  assert.match(last.text, /सिर्फ़ हिंदी, मराठी और इंग्लिश/);
});

test('a place not in Pune (Koramangala): no job there, we will call; never the Pune job list', () => {
  const known = play(['हिंदी', 'ऋषि', 'कोरमंगला']);
  assert.match(known.last.text, /वहाँ अभी कोई नौकरी नहीं है/);
  const unknown = play(['हिंदी', 'ऋषि', 'झुमरीतलैया', 'झुमरीतलैया']);
  assert.match(unknown.said.map((m) => m.text).join(' '), /उस इलाके में अभी हमारी कोई नौकरी नहीं है/);
  assert.ok(unknown.s.general);
  assert.notEqual(unknown.s.step, 'pick');
});

// ---- third test call (13 Dec, English): Tanisha from Kharadi, heard as "Karate", a security guard,
// asked about security jobs and the pay four times and was told "I don't have that" each time.

test('"Karate" for where they live is Kharadi (a sound-alike, only as the answer to the area question)', () => {
  const { s } = play(['English', 'Tanisha', 'Karate.']);
  assert.equal(s.answers.area.key, 'kharadi');
  assert.equal(s.step, 'work');
});

test('"do you have any other jobs?" after the work we do not have reads the jobs, not "noted for later"', () => {
  const { s, last } = play(['English', 'Tanisha', 'Kharadi', 'driver', 'Do you have any other, do you have any other jobs available?']);
  assert.equal(s.step, 'pick');
  assert.match(last.text, /in .*, [\d,]+ rupees a (month|day)/);
  assert.match(last.text, /Which one do you want\?$/);
});

test('being noted for later and asking "any job related to security?" goes back to the security jobs', () => {
  const { s, last } = play(['English', 'Tanisha', 'Kharadi', 'driver', 'no', 'I have worked as a security guard in society. Do you have anything, any job related to that?']);
  assert.equal(s.step, 'pick');
  assert.equal(s.general, false);
  assert.match(last.text, /Security guard in Wakad, 16,500 rupees a month/);
});

test('"Yes I have, but first tell me about security jobs": the Aadhaar yes is kept and not asked again', () => {
  const { s } = play(['English', 'Tanisha', 'Kharadi', 'driver', 'no', 'security guard in society, 3 years',
    'Yes, I have, but first please tell me, do you have any jobs available with respect to security?', 'Security guard in Wakad', 'yes']);
  assert.notEqual(s.step, 'aadhaar');
  assert.equal(s.answers.aadhaar?.has, true);
});

test('"any job that pays 50,000?" is answered from the jobs\' pay, never "I don\'t have that"', () => {
  const steps = ['English', 'Tanisha', 'Kharadi', 'driver', 'no', 'security guard in society, 3 years', 'yes', '25', '50000'];
  const none = play([...steps, 'Do you have any job which pays 50000 rupees?']);
  assert.match(none.last.text, /^There is no job paying ₹50,000 a month right now\. The best paid one: Security supervisor in Baner, 22,000 rupees a month/);
  assert.match(none.last.text, /When can you start work\?$/);
  const some = play(['English', 'Tanisha', 'Kharadi', 'security', 'Any job which pays 20000?']);
  assert.match(some.last.text, /paying ₹20,000 or more: Security supervisor in Baner/);
});

test('"I can start tomorrow, but how much will you pay me?": the date is kept and the pay of their kind of work is read', () => {
  const steps = ['English', 'Tanisha', 'Kharadi', 'driver', 'no', 'security guard in society, 3 years', 'yes', '25', '50000'];
  const { s, said } = play([...steps, 'I can start working from tomorrow, but can you please tell me what what price what wages are? कितना पैसा दोगे मुझे?']);
  const text = said.map((m) => m.text).join(' ');
  assert.match(text, /Security supervisor in Baner, 22,000 rupees a month/);
  assert.doesNotMatch(text, /I don't have that|do not have the wage/);
  assert.equal(s.step, 'pick');
});

test('the read-back fills in the age limit, never "{ageMin}"', () => {
  const { said } = play(['English', 'Tanisha', 'Kharadi', 'driver', 'no', 'security guard in society, 3 years', 'yes',
    'Security guard in Wakad', 'yes', 'yes', 'yes', 'yes']);
  assert.doesNotMatch(said.map((m) => m.text).join(' '), /\{\w+\}/);
});
