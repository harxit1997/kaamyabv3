// The speaking step: the engine decides, the model words the line. checkSpoken() must keep every
// fact of the engine's line and add none; a line that fails is spoken as the engine wrote it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applySpoken, checkSpoken } from '../engine/conversation.js';

const job = { id: 'j', role_key: 'security_guard', area_key: 'wakad', address: 'Green Acres Society, Wakad', shift_type: 'night', shift_start: '20:00', shift_end: '08:00', pay: 16500, pf: true, work_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], slots: ['mon 11:00', 'tue 11:00'], must_haves: {} };
const state = { lang: 'hi', step: 'terms', answers: { area: { key: 'wakad' } }, pending: {} };
const sc = (next, transcript = 'हफ्ते में छुट्टी मिलेगी?', extra = {}) => ({ lang: 'hi', job, state, transcript, next, ...extra });

const TERMS = 'हर हफ्ते एक दिन छुट्टी है। तो एक बार पक्का कर लेते हैं: तनख्वाह 16,500 रुपये महीना, नाइट शिफ्ट, रात 8 से सुबह 8 बजे तक, महीने में 26 दिन, PF मिलेगा। और इस नौकरी के लिए आपको कोई फीस नहीं देनी है। ठीक है?';

test('a natural line that keeps every fact passes', () => {
  const reply = 'जी, हफ्ते में एक दिन की छुट्टी मिलती है। ये नौकरी रात 8 से सुबह 8 बजे की नाइट शिफ्ट है, महीने के 26 दिन, 16,500 रुपये तनख्वाह और PF भी मिलेगा। इसके लिए आपको कोई फीस नहीं देनी है, ये सब ठीक है?';
  assert.deepEqual(checkSpoken(reply, sc(TERMS)), []);
});

test('numbers said as words count ("सोलह हज़ार पाँच सौ")', () => {
  const reply = 'जी, हफ्ते में एक दिन छुट्टी है। रात 8 से सुबह 8 बजे, महीने में 26 दिन, सोलह हज़ार पाँच सौ रुपये और PF मिलेगा। कोई फीस नहीं है। ठीक है?';
  assert.deepEqual(checkSpoken(reply, sc(TERMS)), []);
});

test('a dropped amount fails', () => {
  const reply = 'जी, एक दिन छुट्टी है। नाइट शिफ्ट रात 8 से सुबह 8, महीने में 26 दिन, PF मिलेगा, कोई फीस नहीं। ठीक है?';
  assert.ok(checkSpoken(reply, sc(TERMS)).some((i) => i.startsWith('dropped a number')));
});

test('a changed or invented number fails', () => {
  const reply = 'जी, एक दिन छुट्टी है। तनख्वाह 18,000 रुपये, रात 8 से सुबह 8, 26 दिन, PF, कोई फीस नहीं। ठीक है?';
  const issues = checkSpoken(reply, sc(TERMS));
  assert.ok(issues.some((i) => i.startsWith('number not in the line')));
  assert.ok(issues.some((i) => i.startsWith('dropped a number')));
});

test('"no fee" and PF cannot be dropped', () => {
  const reply = 'जी, एक दिन छुट्टी है। तनख्वाह 16,500 रुपये, रात 8 से सुबह 8, महीने में 26 दिन। ठीक है?';
  const issues = checkSpoken(reply, sc(TERMS));
  assert.ok(issues.some((i) => i.includes('fee')));
  assert.ok(issues.some((i) => i.includes('pf')));
});

test('PF said the wrong way round fails', () => {
  const reply = 'जी, एक दिन छुट्टी है। 16,500 रुपये, रात 8 से सुबह 8, 26 दिन, PF नहीं मिलेगा, कोई फीस नहीं। ठीक है?';
  assert.ok(checkSpoken(reply, sc(TERMS)).includes('wrong PF'));
});

test('a promise or a judgement fails, unless the engine said the same word', () => {
  assert.ok(checkSpoken('बहुत अच्छा जवाब। आपकी नौकरी पक्की है। आधार कार्ड है?', sc('क्या आपके पास आधार कार्ड है?', 'हाँ', { state: { ...state, step: 'aadhaar' } })).some((i) => i.startsWith('banned')));
  // "पक्का कर लेते हैं" is in the engine's own read-back, so the model may say it too.
  const reply = 'जी, एक दिन छुट्टी है। तो पक्का कर लेते हैं: 16,500 रुपये, रात 8 से सुबह 8, 26 दिन, PF, और कोई फीस नहीं। ठीक है?';
  assert.deepEqual(checkSpoken(reply, sc(TERMS)), []);
});

test('the question must stay, and only one', () => {
  const s = sc('आपकी उम्र कितनी है?', 'हाँ, है', { state: { ...state, step: 'age' } });
  assert.deepEqual(checkSpoken('अच्छा, आधार है। आपकी उम्र कितनी है?', s), []);
  assert.ok(checkSpoken('अच्छा, आधार है।', s).includes('the question is missing'));
  assert.ok(checkSpoken('अच्छा, आधार है? आपकी उम्र कितनी है?', s).includes('more than one question'));
});

test('a closing line may not ask anything new', () => {
  const s = sc('आपका इंटरव्यू सोमवार, सुबह 11 बजे पर पक्का है। आधार कार्ड साथ लाइए। धन्यवाद।', 'हाँ, सोमवार ठीक है', { state: { ...state, step: 'end' } });
  assert.deepEqual(checkSpoken('ठीक है, आपका इंटरव्यू सोमवार सुबह 11 बजे पक्का है। आधार कार्ड साथ लेकर आइए। धन्यवाद।', s), []);
  assert.ok(checkSpoken('ठीक है, सोमवार सुबह 11 बजे पक्का है, आधार कार्ड लाइए। और कोई सवाल है?', s).includes('asks something the engine did not'));
});

test('a different day or place fails', () => {
  const s = sc('आपका इंटरव्यू सोमवार, सुबह 11 बजे रख दूँ?', 'ठीक है', { state: { ...state, step: 'slot' } });
  assert.ok(checkSpoken('आपका इंटरव्यू बुधवार सुबह 11 बजे रख दूँ?', s).includes('dropped a day'));
  const a = sc('क्या आपके पास आधार कार्ड है?', 'वाकड', { state: { ...state, step: 'aadhaar' } });
  assert.ok(checkSpoken('हिंजवडी में काम है। क्या आपके पास आधार कार्ड है?', a).some((i) => i.startsWith('wrong place')));
});

test('the wrong script or a garbled word fails', () => {
  const s = sc('आपकी उम्र कितनी है?', 'हाँ', { state: { ...state, step: 'age' } });
  assert.ok(checkSpoken('Okay. How old are you?', s).includes('wrong script'));
  assert.ok(checkSpoken('ठीकhai, आपकी उम्र कितनी है?', s).includes('garbled word'));
});

test('a spoken line replaces the engine messages as one, keeping step, kind and expect, and the template on record', () => {
  const result = { messages: [
    { speaker: 'bot', key: 'answer', step: 'terms', text: 'हर हफ्ते एक दिन छुट्टी है।', text_en: 'One day off.', kind: 'normal' },
    { speaker: 'bot', key: 'terms_ask', step: 'terms', text: 'ठीक है?', text_en: 'Okay?', kind: 'terms', expect: 'yesno' },
  ] };
  applySpoken(result, 'जी, एक दिन छुट्टी है। ठीक है?', 'Yes, one day off. Okay?');
  assert.equal(result.messages.length, 1);
  const m = result.messages[0];
  assert.equal(m.kind, 'terms');
  assert.equal(m.expect, 'yesno');
  assert.equal(m.step, 'terms');
  assert.equal(m.agent.spoken, true);
  assert.equal(m.agent.template.text, 'हर हफ्ते एक दिन छुट्टी है। ठीक है?');
});

test('asked "are you a robot?", the line must say plainly that Riya is automated', () => {
  const s = sc('क्या आपके पास आधार कार्ड है?', 'आप रोबोट हो क्या?', { state: { ...state, step: 'aadhaar' } });
  assert.ok(checkSpoken('अरे नहीं, मैं QuickStaff की तरफ से बात कर रही हूँ। आधार कार्ड है आपके पास?', s).includes('not honest about being automated'));
  assert.deepEqual(checkSpoken('मैं Kaamyab की ऑटोमेटेड असिस्टेंट हूँ। अच्छा, आधार कार्ड है आपके पास?', s), []);
});

test('a question the job cannot answer stays "I will ask the agency": the model may not answer it', () => {
  const s = sc('यह मैं QuickStaff से पूछकर बताऊँगी। आपका कोई और सवाल है?', 'खाना मिलेगा क्या?', { asked: true });
  assert.ok(checkSpoken('खाना तो नहीं मिलेगा, पर uniform मिलेगी। और कोई सवाल है?', s).some((i) => i.startsWith('dropped (') && i.includes('ask')));
  assert.deepEqual(checkSpoken('खाने के बारे में मैं QuickStaff से पूछकर बताऊँगी। और कोई सवाल है आपका?', s), []);
});

test('the caller\'s pay ask is never repeated back as if agreed', () => {
  const s = sc('तनख्वाह 16,500 रुपये महीना है। ठीक है?', 'अठारह हज़ार दे सकते हो क्या?', { asked: true });
  assert.ok(checkSpoken('हाँ, 18,000 तो थोड़ा ज़्यादा है। तनख्वाह 16,500 रुपये महीना है। ठीक है?', s).some((i) => i.startsWith('number not in')));
  assert.deepEqual(checkSpoken('इस नौकरी में तनख्वाह 16,500 रुपये महीना ही है। ठीक है?', s), []);
});

test('a line may not claim something was done, or that there are no jobs, unless the engine said so', () => {
  const s = sc('अभी हमारे पास सिक्योरिटी और बैंक्वेट सर्वर की नौकरियाँ हैं। आप कौन सा काम चाहते हैं?', 'मेरा नाम हर्षित है', { state: { ...state, step: 'work' } });
  assert.ok(checkSpoken('हर्षित जी, नाम ठीक कर लिया। सिक्योरिटी और बैंक्वेट सर्वर की नौकरियाँ हैं। कौन सा काम चाहिए?', s).includes('claims something was done'));
  const g = sc('ठीक है। आपकी जानकारी नोट कर लेती हूँ, नौकरी आते ही हम कॉल करेंगे। आप कौन सा काम चाहते हैं?', 'बैंक्वेट वाला बताइए');
  assert.ok(checkSpoken('अभी नौकरी का कोई opening नहीं है, पर आते ही कॉल आ जाएगा। आप कौन सा काम चाहते हैं?', g).includes('says there are no jobs'));
  assert.deepEqual(checkSpoken('ठीक है, आपकी जानकारी नोट कर लेती हूँ। नौकरी आते ही हम कॉल करेंगे। तो आप कौन सा काम चाहते हैं?', g), []);
});
