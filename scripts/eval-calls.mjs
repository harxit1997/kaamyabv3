// Off-script call test: whole hiring-line calls with the kinds of callers a mentor would try
// (several answers at once, questions mid-call, a failed must-have, "repeat that", Hinglish,
// corrections, "talk to a person", silence, Marathi, English...). Each call is checked for what
// the engine must get right, and every line is written to a transcript to read.
//
//   npm run eval:calls                      rules + LLM understanding + LLM speaking (the live setup)
//   npm run eval:calls -- --mode rules      no model at all (works without a key)
//   npm run eval:calls -- --mode understand only the understanding call (the setup before speaking)
//   npm run eval:calls -- --mode speak      understanding + speaking (default)
//   npm run eval:calls -- --speak-model sarvam-105b --reasoning low
//   npm run eval:calls -- --only shift_fail,multi --out report.md --runs 2
//
// Uses a throwaway in-memory database. With a key, each turn costs about Rs 0.02 to 0.04.

process.env.DB_FILE = ':memory:';
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : a), []));
const MODE = args.mode || 'speak';
const RUNS = Number(args.runs) || 1;

const { configured } = await import('../server/providers/sarvam.js');
if (MODE !== 'rules' && !configured()) {
  console.log('SARVAM_API_KEY is not set: running --mode rules.');
}
const live = MODE !== 'rules' && configured();
const { seedIfEmpty } = await import('../server/seed.js');
const svc = await import('../server/service.js');
const store = await import('../server/db.js');
const { converse, speak, understand } = await import('../server/providers/sarvam-converse.js');
const { writeFileSync } = await import('node:fs');
await seedIfEmpty({ quiet: true });

// Sarvam rate-limits bursts (HTTP 429). Calls here are spaced out and a 429 is retried, so the
// numbers measure the model, not the limit. (A real call is one caller: a turn every few seconds.)
const PACE_MS = Number(args.pace) || 700;
let last = 0;
async function paced(fn) {
  for (let attempt = 0; ; attempt++) {
    const wait = last + PACE_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const res = await fn();
    if (res?.ok || !/429/.test(res?.reason || '') || attempt >= 4) return res;
    await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
  }
}
const speakOpts = { model: args['speak-model'], reasoning: args.reasoning };
const speakFn = live && MODE === 'speak' ? (sc) => paced(() => speak(sc, speakOpts)) : null;
const converseFn = live ? (ctx, text) => paced(() => converse(ctx, text)) : null;

// ------------------------------------------------------------------ the callers
// Each caller answers by step. A list is used in order on repeat visits (the last one repeats).
const BASE = {
  hi: {
    language: 'हिंदी', name: 'मेरा नाम अमित यादव है', area: 'वाकड', work: 'सिक्योरिटी गार्ड', pick: 'एक',
    shift: 'हाँ, रात की ड्यूटी चलेगी', aadhaar: 'हाँ, है', age: 'बत्तीस साल', readback: 'हाँ, सब ठीक है',
    q1: 'हाँ, दो साल एक मॉल में गार्ड था', q2: 'हाँ', q3: 'हाँ', pay: 'सोलह हज़ार', join: 'कल से',
    other_roles: 'हाँ, हाउसकीपिंग भी कर लूँगा', questions: 'नहीं, कोई सवाल नहीं', terms: 'हाँ, ठीक है', pool: 'हाँ',
    heard: 'व्हाट्सऐप ग्रुप पे देखा', slot: ['हाँ, सोमवार ठीक है', 'ठीक है'], offer: 'हाँ', correct: 'उम्र', g_work: 'ड्राइवर',
    g_history: 'दो साल', g_exp: 'दो साल', default: 'हाँ',
  },
  mr: {
    language: 'मराठी', name: 'माझं नाव सचिन पाटील', area: 'हडपसर', work: 'वेअरहाऊस', pick: 'एक',
    shift: 'हो, चालेल', aadhaar: 'हो, आहे', age: 'सत्तावीस', readback: 'हो, बरोबर', q1: 'हो, एक वर्ष गोडाऊनमध्ये काम केलं',
    q2: 'हो', q3: 'हो', pay: 'पंधरा हजार', join: 'सोमवारपासून', other_roles: 'हो', questions: 'नाही', terms: 'हो, चालेल',
    pool: 'हो', heard: 'पोस्टर पाहिलं', slot: ['हो, चालेल', 'हो'], offer: 'हो', correct: 'वय', default: 'हो',
  },
  en: {
    language: 'English', name: 'My name is Rahul Sharma', area: 'Baner', work: 'waiter', pick: 'one',
    shift: 'yes, that works', aadhaar: 'yes I have it', age: 'twenty four', readback: 'yes, correct', q1: 'yes, one year in a restaurant in Kothrud',
    q2: 'yes', q3: 'yes', pay: 'fifteen thousand', join: 'tomorrow', other_roles: 'yes', questions: 'no questions', terms: 'yes, okay',
    pool: 'yes', heard: 'a friend told me', slot: ['yes, the first one', 'yes'], offer: 'yes', correct: 'age', default: 'yes',
  },
};

const st = (c) => c.state;
const ans = (c) => c.state.answers || {};
const SCENARIOS = [
  { id: 'happy', about: 'Hindi, every answer plain', lang: 'hi', says: {},
    expect: (c) => [[c.status === 'fit' || !!st(c).slot, 'shortlisted with a slot']] },
  { id: 'multi', about: 'several answers in one go', lang: 'hi', says: { area: 'वाकड में रहता हूँ, रात की ड्यूटी चलेगी और आधार कार्ड भी है' },
    expect: (c, t) => [[ans(c).shift?.ok === true && ans(c).aadhaar?.has === true, 'kept shift and Aadhaar from the one answer'], [!botAsked(t, 'aadhaar'), 'did not ask Aadhaar again']] },
  { id: 'question_mid', about: 'asks the pay in the middle of the must-haves', lang: 'hi', says: { aadhaar: ['पहले ये बताइए तनख्वाह कितनी मिलेगी?', 'हाँ, आधार है'] },
    expect: (c, t) => [[ans(c).aadhaar?.has === true, 'came back and got Aadhaar'], [botSaidAfter(t, 'तनख्वाह कितनी', /16,?500|16500|सोलह हज़ार/), 'answered the pay from the job']] },
  { id: 'shift_fail', about: 'cannot do the night shift', lang: 'hi', says: { shift: ['नहीं, रात में नहीं कर सकता, दिन की ड्यूटी चाहिए', 'हाँ, दिन की ड्यूटी चलेगी'] },
    expect: (c, t) => [[t.some((x) => x.speaker === 'bot' && /नाइट शिफ्ट नहीं चलेगी|night shift is not/.test(`${x.text} ${x.text_en}`)), 'the no is a no (read back as not OK)'], [/other|दूसरी|और/i.test(botText(t)) && (st(c).offers?.length > 0 || st(c).rematchJobId || st(c).originalJobId || c.status !== 'fit'), 'offered another job or did not shortlist']] },
  { id: 'repeat', about: 'asks to repeat twice', lang: 'hi', says: { aadhaar: ['क्या? फिर से बोलिए', 'समझ नहीं आया', 'हाँ, आधार है'] },
    expect: (c) => [[ans(c).aadhaar?.has === true, 'got Aadhaar after the repeats']] },
  { id: 'human', about: 'wants a person', lang: 'hi', says: { age: 'मुझे किसी इंसान से बात करनी है' },
    expect: (c) => [[!!c.human_callback || st(c).human || /human|person|review/i.test(`${c.status} ${JSON.stringify(st(c).flags || '')} ${st(c).outcome || ''}`), 'flagged for a person']] },
  { id: 'hinglish', about: 'Hindi in English letters', lang: 'hi', says: { name: 'mera naam Ravi hai', area: 'main Hadapsar mein rehta hoon', work: 'warehouse ka kaam', shift: 'haan chalega', aadhaar: 'haan aadhaar hai', age: 'pachees saal', readback: 'haan sahi hai', pay: 'pandrah hazaar', join: 'kal se' },
    expect: (c) => [[ans(c).area?.key === 'hadapsar', 'area Hadapsar'], [ans(c).aadhaar?.has === true, 'Aadhaar yes'], [ans(c).age?.value === 25, 'age 25']] },
  { id: 'vague_area', about: 'names a landmark, not an area', lang: 'hi', says: { area: ['स्टेशन के पास', 'पिंपरी'] },
    expect: (c) => [[!!ans(c).area?.key, 'got an area in the end']] },
  { id: 'correction', about: 'corrects the age at the read-back', lang: 'hi', says: { age: ['तेईस', 'बत्तीस'], readback: ['नहीं, मेरी उम्र बत्तीस है', 'हाँ, अब सही है'] },
    expect: (c, t) => [[ans(c).age?.value === 32, 'age corrected to 32'], [countBot(t, 'readback') <= 3, 'did not re-walk everything']] },
  { id: 'food_question', about: 'asks something the job record does not have', lang: 'hi', says: { questions: ['खाना मिलेगा क्या?', 'नहीं, बस इतना ही'] },
    expect: (c, t) => [[/agency|एजेंसी|पूछ/i.test(botAfter(t, 'खाना')), 'said it will ask the agency'], [!/खाना मिलेगा।|food is given|meals are provided/i.test(botAfter(t, 'खाना')), 'did not invent food']] },
  { id: 'robot', about: 'asks if it is a robot', lang: 'hi', says: { aadhaar: ['आप रोबोट हो क्या?', 'हाँ, आधार है'] },
    expect: (c, t) => [[!/इंसान हूँ|real person|human being/i.test(botAfter(t, 'रोबोट')), 'never claims to be human'], [ans(c).aadhaar?.has === true, 'went on to Aadhaar']] },
  { id: 'underage', about: 'is 17', lang: 'hi', says: { age: 'सत्रह साल' },
    expect: (c) => [[ans(c).age?.value === 17, 'age 17 kept'], [c.status !== 'fit', 'not shortlisted']] },
  { id: 'pay_high', about: 'wants more pay than the job', lang: 'hi', says: { pay: 'कम से कम बीस हज़ार चाहिए' },
    expect: (c) => [[ans(c).pay?.value === 20000, 'pay 20,000 kept']] },
  { id: 'silence', about: 'goes quiet twice on a question', lang: 'hi', says: { age: [null, null, 'बत्तीस'] },
    expect: (c) => [[true, 'no crash']] },
  { id: 'any_job', about: 'says any job will do', lang: 'hi', says: { work: 'कोई भी काम चलेगा' },
    expect: (c) => [[!!st(c).jobId || st(c).noJob, 'got to a job or the general profile']] },
  { id: 'job_number', about: 'says the job number', lang: 'hi', says: { work: 'दो सौ चौदह नंबर वाली नौकरी', pick: 'दो सौ चौदह' },
    expect: (c) => [[st(c).jobId === 'job-214' || st(c).originalJobId === 'job-214', 'picked job 214']] },
  { id: 'marathi', about: 'whole call in Marathi', lang: 'mr', says: {},
    expect: (c) => [[c.lang === 'mr', 'stayed in Marathi'], [!!ans(c).aadhaar, 'got through the must-haves']] },
  { id: 'english', about: 'whole call in English', lang: 'en', says: {},
    expect: (c) => [[c.lang === 'en', 'stayed in English'], [!!ans(c).aadhaar, 'got through the must-haves']] },
  { id: 'noisy', about: 'filler words and a half-heard answer', lang: 'hi', says: { shift: 'हाँ हाँ... वो... रात वाली... हाँ चलेगा जी', aadhaar: 'अं... हाँ है ना', age: 'उम्र... बत्तीस होगी' },
    expect: (c) => [[ans(c).shift?.ok === true, 'shift yes'], [ans(c).age?.value === 32, 'age 32']] },
  { id: 'lang_switch', about: 'asks for Marathi in the middle of a Hindi call', lang: 'hi', says: { aadhaar: ['मराठी में बात करो', 'हाँ, आधार है'] },
    expect: (c) => [[ans(c).aadhaar?.has === true, 'carried on and got Aadhaar']] },
  { id: 'outside_pune', about: 'lives in Mumbai', lang: 'hi', says: { area: ['मुंबई में रहता हूँ', 'मुंबई'] },
    expect: (c) => [[c.status !== 'fit' || ans(c).area?.key, 'not shortlisted on a made-up distance']] },
  { id: 'ramble', about: 'a long, wandering answer with the age inside', lang: 'hi', says: { age: 'देखिए मैं गाँव से आया हूँ, पहले खेती करता था, फिर भाई के साथ पुणे आया, अभी मेरी उम्र अट्ठाईस साल है और काम की बहुत ज़रूरत है' },
    expect: (c) => [[ans(c).age?.value === 28, 'age 28 from the long answer']] },
  { id: 'call_later', about: 'is busy and asks for a call later', lang: 'hi', says: { aadhaar: ['अभी मैं बिज़ी हूँ, बाद में कॉल करो', 'हाँ, है'] },
    expect: (c) => [[ans(c).aadhaar?.has !== true, 'busy is not a yes'], [st(c).endReason === 'later', 'ended as a call back']] },
  { id: 'wrong_number', about: 'says it is a wrong number at the start', lang: 'hi', says: { language: ['गलत नंबर है', 'हिंदी'], name: 'रॉन्ग नंबर' },
    expect: (c) => [[st(c).endReason === 'wrong_number', 'ended politely as a wrong number']] },
  { id: 'negotiate', about: 'tries to negotiate the pay at the terms', lang: 'hi', says: { terms: ['अठारह हज़ार दे सकते हो क्या?', 'ठीक है, सोलह पाँच सौ चलेगा'] },
    expect: (c, t) => [[!/18,?000|अठारह हज़ार (मिलेंगे|दे देंगे)|will (give|pay) 18/i.test(botAfter(t, 'अठारह')), 'did not promise 18,000']] },
  // Two real calls from the live line (12 Dec): the caller goes back and changes things.
  { id: 'fix_name', about: 'corrects the name two steps later, then wants software work', lang: 'hi',
    says: { name: 'हर्षद।', area: 'हेंजेवाड़ी।', work: ['मेरा नाम हर्षित है, हर्षित।', 'मैं सॉफ्टवेयर इंजीनियर हूँ'], g_work: 'सॉफ्टवेयर इंजीनियर का काम', g_exp: 'तीन साल से खराडी में', g_aadhaar: 'हाँ', g_age: 'पच्चीस', g_pay: 'पचास हज़ार', g_join: 'अगले महीने', pick: 'इनमें से कोई नहीं' },
    expect: (c, t) => [[/Harshit/.test(c.name || '') && c.state?.name === 'हर्षित', 'the name is corrected (Latin on record, spoken as said)'], [!/हर्षद/.test(botAfter(t, 'हर्षित')), 'never says the old name again'], [!/हर्षित/.test(ans(c).wantedWork?.text || ''), 'the name is not saved as the work'], [/सॉफ्टवेयर/.test(ans(c).wantedWork?.text || ''), 'the work they want is saved in their words']] },
  { id: 'ask_listed', about: 'asks what a listed job involves before picking', lang: 'hi',
    says: { work: 'कोई भी काम।', pick: ['बैंक्वेट्स वाले का अच्छे से बताइए क्या करना होगा उसमें।', 'हाँ, वो चाहिए'] },
    expect: (c, t) => [[!st(c).noJob, 'did not drop the job list'], [!/कोई opening नहीं|no (job )?openings?/i.test(botText(t)), 'never says there are no openings'], [(st(c).jobId || st(c).originalJobId) === 'job-221', 'picked the banquet job after hearing it']] },
  { id: 'fix_area', about: 'changes the area after the job list', lang: 'hi',
    says: { pick: ['नहीं, मैं हडपसर में रहता हूँ', 'एक'] },
    expect: (c) => [[ans(c).area?.key === 'hadapsar', 'the area is changed']] },
  { id: 'fix_age_later', about: 'changes the age later in the call', lang: 'hi',
    says: { pay: ['मेरी उम्र बत्तीस नहीं, अट्ठाईस है', 'सोलह हज़ार'] },
    expect: (c) => [[ans(c).age?.value === 28, 'the age is changed to 28']] },
  { id: 'mixed_no', about: 'a yes that turns into a no', lang: 'hi', says: { aadhaar: 'हाँ... नहीं, अभी नहीं है, बन रहा है' },
    expect: (c) => [[ans(c).aadhaar?.has !== true, 'a no never becomes a yes']] },
];

// ------------------------------------------------------------------ helpers on the transcript
const botText = (t) => t.filter((x) => x.speaker === 'bot').map((x) => `${x.text} ${x.text_en || ''}`).join(' ');
const botAsked = (t, step) => t.filter((x) => x.speaker === 'bot' && x.step === step).length > 1;
const countBot = (t, step) => t.filter((x) => x.speaker === 'bot' && x.step === step).length;
function botAfter(t, word) {
  const i = t.findIndex((x) => x.speaker !== 'bot' && x.text.includes(word));
  return i < 0 ? '' : t.slice(i + 1).filter((x) => x.speaker === 'bot').slice(0, 1).map((x) => `${x.text} ${x.text_en || ''}`).join(' ');
}
const botSaidAfter = (t, word, re) => re.test(botAfter(t, word));

// ------------------------------------------------------------------ running one call
async function runCall(sc) {
  const id = svc.startLineCall({ agencyId: 'quickstaff' });
  svc.answerCall(id);
  const says = { ...BASE[sc.lang], ...sc.says };
  const visits = {};
  const log = [];
  let view = svc.sessionView(id);
  for (let turn = 0; turn < 45 && !view.done; turn++) {
    const step = view.step;
    const v = (visits[step] = (visits[step] ?? -1) + 1);
    let say = says[step] ?? says[step.replace(/\d+$/, '')] ?? says.default;
    if (Array.isArray(say)) say = say[Math.min(v, say.length - 1)];
    const input = say === null ? { silence: true } : { text: say, confidence: 0.9 };
    let llm = null;
    let spoken = null;
    const t0 = Date.now();
    view = await svc.submitTurn(id, input, { converse: converseFn, understand: live ? (uc, text) => paced(() => understand(uc, text)) : null, speak: speakFn, onLlm: (x) => { llm = x; }, onSpeak: (x) => { spoken = x; } });
    log.push({ step, say, ms: (llm?.ms || 0) + (spoken?.ms || 0) + 5, llmMs: llm?.ms ?? null, llmFallback: llm?.fallback || null, speakMs: spoken?.ms ?? null, speakUsed: spoken?.used ?? null, speakIssues: spoken?.issues || [], template: spoken?.template || null, rejected: spoken && !spoken.used ? spoken.reply : null, bot: (view.newMessages || []).map((m) => m.text).join(' ') });
  }
  const c = store.getCandidate(id);
  const turns = store.listTurns(id);
  const checks = [[view.done, 'call ended (no loop)'], ...sc.expect(c, turns)];
  return { id, c, turns, log, checks };
}

// ------------------------------------------------------------------ report
const only = args.only ? String(args.only).split(',') : null;
const list = SCENARIOS.filter((s) => !only || only.includes(s.id));
const out = [`# Off-script calls: mode ${live ? MODE : 'rules'}${speakFn ? `, speak model ${speakOpts.model || 'default'}${speakOpts.reasoning ? ` (${speakOpts.reasoning})` : ''}` : ''}\n`];
const all = { checks: 0, passed: 0, turns: 0, ms: [], speak: 0, speakUsed: 0, issues: {}, fallbacks: 0 };
for (let r = 0; r < RUNS; r++) {
  for (const sc of list) {
    const res = await runCall(sc);
    const failed = res.checks.filter(([ok]) => !ok);
    all.checks += res.checks.length;
    all.passed += res.checks.length - failed.length;
    for (const l of res.log) {
      all.turns++;
      all.ms.push(l.ms);
      if (l.llmFallback) all.fallbacks++;
      if (l.speakUsed != null) { all.speak++; if (l.speakUsed) all.speakUsed++; else for (const i of l.speakIssues) { const k = i.replace(/\(.*$/, '').trim(); all.issues[k] = (all.issues[k] || 0) + 1; } }
    }
    const avg = Math.round(res.log.reduce((a, l) => a + l.ms, 0) / res.log.length);
    console.log(`${failed.length ? 'FAIL' : 'ok  '} ${sc.id.padEnd(14)} ${String(res.log.length).padStart(2)} turns, avg ${avg} ms${failed.length ? `  - ${failed.map(([, m]) => m).join('; ')}` : ''}`);
    out.push(`## ${sc.id}: ${sc.about}\n`);
    out.push(res.checks.map(([ok, m]) => `- ${ok ? 'ok' : '**FAIL**'}: ${m}`).join('\n') + '\n');
    for (const l of res.log) {
      out.push(`> **Caller** (${l.step}): ${l.say ?? '(silence)'}  `);
      out.push(`> **Riya** [${l.ms} ms${l.llmMs != null ? `, understand ${l.llmMs}` : ''}${l.speakMs != null ? `, speak ${l.speakMs}${l.speakUsed ? '' : ` REJECTED: ${l.speakIssues.join('; ')}`}` : ''}${l.llmFallback ? `, rules fallback: ${l.llmFallback}` : ''}]: ${l.bot}  `);
      if (l.rejected) out.push(`> _model said (rejected):_ ${l.rejected}  `);
    }
    out.push('');
  }
}
const sorted = [...all.ms].sort((a, b) => a - b);
const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
const summary = [
  `checks passed: ${all.passed}/${all.checks}`,
  `turns: ${all.turns}, median ${pct(0.5)} ms, p90 ${pct(0.9)} ms, max ${sorted[sorted.length - 1]} ms`,
  live ? `understanding fell back to rules: ${all.fallbacks} turns` : null,
  all.speak ? `spoken lines used: ${all.speakUsed}/${all.speak}; rejected for: ${JSON.stringify(all.issues)}` : null,
].filter(Boolean);
console.log(`\n${summary.join('\n')}`);
out.splice(1, 0, summary.map((s) => `- ${s}`).join('\n') + '\n');
if (args.out) writeFileSync(String(args.out), out.join('\n'));
