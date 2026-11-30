// Live evaluation of the LLM conversation mode against the real Sarvam model.
//   npm run eval:conversation              utterance-by-utterance report
//   npm run eval:conversation -- --sample  one full Hindi interview, as a transcript
// Needs SARVAM_API_KEY in .env (about Rs 0.02 per model call). Uses a throwaway in-memory database;
// the steps before each test utterance are answered by the rules only (no model calls).

process.env.DB_FILE = ':memory:';
const { configured } = await import('../server/providers/sarvam.js');
if (!configured()) {
  console.log('SARVAM_API_KEY is not set in .env: nothing to evaluate (the app runs in rules mode).');
  process.exit(0);
}
const { seedIfEmpty } = await import('../server/seed.js');
const svc = await import('../server/service.js');
const store = await import('../server/db.js');
const { loginWorker } = await import('../server/auth.js');
const { converse } = await import('../server/providers/sarvam-converse.js');
await seedIfEmpty({ quiet: true });

let phoneN = 0;
function newCall(lang = 'hi', jobId = 'picker-hadapsar') {
  const user = loginWorker({ phone: `91111${String(++phoneN).padStart(5, '0')}`, name: 'Ravi Kumar', lang });
  const id = svc.applyToJob({ jobId, user, lang });
  svc.answerCall(id);
  return id;
}
const rulesTurn = (id, text) => svc.submitTurn(id, { text, confidence: 1 });
async function llmTurn(id, text) {
  let llm = null;
  const view = await svc.submitTurn(id, { text, confidence: 0.9 }, { converse, onLlm: (x) => { llm = x; } });
  return { view, llm };
}

function slotsText(slots = {}) {
  const s = Object.entries(slots).map(([k, v]) => {
    const val = v.key ?? v.value ?? (v.ok ?? v.has ?? v.text_en);
    return `${k}=${typeof val === 'boolean' ? (val ? 'yes' : 'no') : val}`;
  });
  return s.length ? s.join(', ') : '(none)';
}

async function evaluate() {
  const ROUTES = {
    aadhaar: ['हाँ जी', 'मुंढवा में', 'हाँ चलेगा'],
    area: ['हाँ जी'],
  };
  const CASES = [
    ['aadhaar', 'kaam kya hai?'],
    ['aadhaar', 'salary kitni milegi?'],
    ['aadhaar', 'haan hai'],
    ['aadhaar', 'abhi nahi hai, bana raha hoon'],
    ['aadhaar', 'kya? phir se boliye'],
    ['area', 'Bommanahalli mein rehta hoon aur night shift chalega'],
    ['area', 'Silk Board ke paas'],
    ['area', 'insaan se baat karni hai'],
    ['aadhaar', 'ಕೆಲಸ ಏನು?'],
    ['aadhaar', 'ಹೌದು, ಆಧಾರ್ ಇದೆ'],
    ['aadhaar', 'aap robot ho kya?'],
    // Pune versions of the Bengaluru lines (the app's area table is Pune only).
    ['area', 'Hadapsar mein rehta hoon aur night shift chalega'],
    ['area', 'Solapur Road ke paas'],
  ];
  console.log('LLM conversation eval: picker job, Hadapsar (night shift, Rs 16,500), Hindi call\n');
  for (const [step, text] of CASES) {
    const id = newCall('hi');
    for (const t of ROUTES[step]) await rulesTurn(id, t);
    const before = store.getCandidate(id).state.step;
    const { view, llm } = await llmTurn(id, text);
    console.log(`── [${before} step] "${text}"`);
    if (!llm || llm.fallback) {
      console.log(`   FALLBACK to rules (${llm?.fallback || 'not sent'}) after ${llm?.ms ?? 0} ms${llm?.sample ? `: ${llm.sample}` : ''}`);
    } else {
      console.log(`   intent: ${llm.intent}${llm.topic ? ` (topic: ${llm.topic})` : ''}   ·   ${llm.ms} ms`);
      console.log(`   accepted slots: ${slotsText(llm.slots)}`);
      if (llm.rejected.length) console.log(`   rejected slots: ${llm.rejected.map((r) => `${r.name}=${r.value} (${r.reason})`).join('; ')}`);
      console.log(`   model reply: ${llm.raw.reply_text}`);
      if (llm.replyIssues.length) console.log(`   reply rejected: ${llm.replyIssues.join('; ')}`);
    }
    const said = view.newMessages.map((m) => m.text).join(' ');
    console.log(`   Kaamyab says (${llm?.spoken ? `model reply${llm.spoken === 'prefix' ? ' + engine question' : ''}` : 'engine template'}): ${said}`);
    console.log(`   next step: ${view.step}${view.done ? ` (call ended: ${store.getCandidate(id).status})` : ''}\n`);
  }
}

async function sample() {
  const id = newCall('hi');
  // The worker answers whatever Kaamyab is asking (by step). Queues are used in order; the last
  // entry repeats if the same question comes again. The flow includes a vague answer (clarification),
  // a multi-slot answer and a job question in the middle of the interview.
  const script = {
    consent: ['हाँ जी, बोलिए'],
    area: ['सोलापुर रोड के पास रहता हूँ', 'हडपसर में रहता हूँ, गाडीतळ के पास, और नाइट शिफ्ट भी चलेगा'],
    shift: ['हाँ, नाइट शिफ्ट चलेगा'],
    aadhaar: ['पहले बताइए, पगार कितनी मिलेगी?', 'हाँ, आधार कार्ड है'],
    age: ['पिछले महीने चौबीस का हुआ'],
    readback: ['हाँ सही है'],
    q1: ['ग्राहक से माफ़ी माँगूँगा और स्टोर मैनेजर को बताऊँगा'],
    q2: ['डी-मार्ट में एक साल सामान लगाने का काम किया'],
    pay: ['सोलह सत्रह हज़ार के आसपास'],
    join: ['अगले सोमवार से आ सकता हूँ'],
    questions: ['PF मिलेगा क्या?', 'नहीं, बस इतना ही'],
    slot: ['मंगलवार वाला ठीक है'],
    correct: ['सब सही है'],
    offer: ['हाँ'],
  };
  const used = {};
  const notes = [];
  for (let turn = 0; turn < 20 && !svc.sessionView(id).done; turn++) {
    const step = store.getCandidate(id).state.step;
    const q = script[step] || ['हाँ'];
    const a = q[Math.min(used[step] || 0, q.length - 1)];
    used[step] = (used[step] || 0) + 1;
    const { llm } = await llmTurn(id, a);
    const rej = llm?.rejected?.length ? `; rejected ${llm.rejected.map((r) => `${r.name} (${r.reason})`).join(', ')}` : '';
    notes.push(llm?.fallback ? `fallback to rules: ${llm.fallback}` : llm ? `${llm.intent}; slots ${slotsText(llm.slots)}${rej}; ${llm.spoken ? `spoke model reply${llm.spoken === 'prefix' ? ' + engine question' : ''}` : 'spoke template'}${llm.replyIssues.length ? ` (reply rejected: ${llm.replyIssues.join('; ')})` : ''}; ${llm.ms} ms` : '');
  }
  const c = store.getCandidate(id);
  let i = 0;
  console.log('Sample interview: picker job, Hadapsar, Hindi\n');
  for (const t of store.listTurns(id)) {
    if (t.speaker === 'bot') {
      console.log(`Kaamyab: ${t.text}`);
      if (t.text_en) console.log(`         (${t.text_en})`);
    } else {
      console.log(`Worker:  ${t.text}`);
      console.log(`         [${notes[i++] || ''}]`);
    }
  }
  const a = c.state.answers;
  console.log(`\nOutcome: ${c.status}; slot ${c.slot}; area ${a.area?.key}; shift ok ${a.shift?.ok}; Aadhaar ${a.aadhaar?.has}; age ${a.age?.value}; pay ${a.pay?.value}; join ${a.join?.key}; asked about ${a.topics.join(', ') || '-'}`);
}

if (process.argv.includes('--sample')) await sample();
else await evaluate();
