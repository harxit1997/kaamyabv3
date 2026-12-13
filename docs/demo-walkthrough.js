// Kaamyab: narrated browser walkthrough of docs/final-demo-script.md.
// Load on any logged-in admin page:  import('/_demo/walk.js?' + Date.now())
// Narrator: the browser's English voice. Riya: Sarvam voice (/api/tts). Caller: the same voice, pitched down.
// The call is a real hiring-line call through the engine (/api/line/quickstaff/try), so the
// scorecard that follows is the one this call created.

document.getElementById('kw-root')?.remove();
window.speechSynthesis?.cancel();

const S = { stop: false, jobId: null, callId: null };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await wait(150); } return null; };
const scope = () => document.querySelector('main') || document.body;
const els = () => [...scope().querySelectorAll('*')].filter((e) => !e.closest('#kw-root'));
const leaf = (t) => { const a = els(); return a.find((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() === t)) || a.find((e) => e.children.length === 0 && e.textContent.trim().startsWith(t)); };
const find = (t, ms) => until(() => leaf(t), ms);
const card = (e) => { let x = e; for (let i = 0; i < 9 && x; i++, x = x.parentElement) { const cs = getComputedStyle(x); if (parseFloat(cs.borderTopLeftRadius) >= 10 && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && x.getBoundingClientRect().width > 220) return x; } return e.parentElement || e; };
const go = async (path) => { history.pushState({}, '', path); dispatchEvent(new PopStateEvent('popstate')); await wait(1200); };
const setVal = (el, v) => { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
const click = (el) => { el?.scrollIntoView({ block: 'center' }); el?.click(); };

// ---------------------------------------------------------------- overlay
const root = document.createElement('div'); root.id = 'kw-root';
root.innerHTML = `
<style>
#kw-root{font-family:'Instrument Sans',sans-serif}
#kw-box{position:fixed;border:3px solid #ef5b1c;border-radius:14px;pointer-events:none;transition:all .6s ease;z-index:99998;opacity:0}
#kw-cur{position:fixed;left:40px;top:40px;width:22px;height:22px;pointer-events:none;transition:all .8s ease;z-index:99999}
#kw-cap{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);width:min(860px,80vw);background:#111a29;color:#f4f2ed;font:500 18px/1.45 'Instrument Sans',sans-serif;padding:14px 20px;border-radius:12px;z-index:99999;display:none}
#kw-cap b{color:#ef5b1c;font-weight:600;margin-right:6px}
.kw-btn{position:fixed;bottom:24px;z-index:100000;border:0;border-radius:12px;padding:14px 22px;font:600 17px 'Instrument Sans',sans-serif;cursor:pointer}
#kw-play{right:24px;background:#ef5b1c;color:#fff}
#kw-stop{right:24px;background:#1d2b44;color:#fff;display:none}
#kw-call{position:fixed;inset:0;background:rgba(17,26,41,.55);z-index:99990;display:none;align-items:center;justify-content:center}
#kw-phone{width:440px;height:min(760px,88vh);background:#111a29;border-radius:32px;padding:26px 22px 20px;display:flex;flex-direction:column;color:#f4f2ed;border:1px solid #2c3c58}
#kw-phone .top{text-align:center;margin-bottom:14px}
#kw-phone .num{font:600 22px 'IBM Plex Mono',monospace}
#kw-phone .st{font-size:14px;color:#9aa3b2;margin-top:4px}
#kw-phone .step{display:inline-block;margin-top:8px;font:600 12px 'IBM Plex Mono',monospace;letter-spacing:.06em;text-transform:uppercase;color:#ef5b1c}
#kw-log{flex:1;overflow:auto;display:flex;flex-direction:column;gap:10px;padding:4px 2px}
.kw-b{max-width:86%;padding:10px 13px;border-radius:14px;background:#1d2b44}
.kw-b.w{align-self:flex-end;background:#f4f2ed;color:#111a29}
.kw-b .o{font:500 16px/1.45 'Mukta','Instrument Sans',sans-serif}
.kw-b .e{font-size:13px;line-height:1.35;color:#9aa3b2;margin-top:3px}
.kw-b.w .e{color:#646d7e}
.kw-b.now{outline:2px solid #ef5b1c}
#kw-phone .end{margin:14px auto 0;width:64px;height:64px;border-radius:32px;background:#c8372d;display:flex;align-items:center;justify-content:center}
</style>
<div id="kw-box"></div>
<div id="kw-cur"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 2l7 19 2.5-7.5L20 11z" fill="#111a29" stroke="#fff" stroke-width="1.5"/></svg></div>
<div id="kw-cap"></div>
<div id="kw-call"><div id="kw-phone">
  <div class="top"><div class="num">020 4870 1122</div><div class="st" id="kw-st">Calling the hiring line…</div><div class="step" id="kw-stp"></div></div>
  <div id="kw-log"></div>
  <div class="end"><svg width="28" height="28" viewBox="0 0 24 24"><path d="M3 15c5-5 13-5 18 0l-2.5 2.5-3-1.5v-3c-2.5-1-5.5-1-8 0v3l-3 1.5z" fill="#fff"/></svg></div>
</div></div>
<button class="kw-btn" id="kw-play">Play the demo</button>
<button class="kw-btn" id="kw-stop">Stop</button>`;
document.body.appendChild(root);
const $ = (id) => root.querySelector('#' + id);
const box = $('kw-box'), cur = $('kw-cur'), cap = $('kw-cap'), play = $('kw-play'), stopB = $('kw-stop');

const point = (target, highlight) => {
  if (!target) return;
  const c = highlight || target;
  const r = c.getBoundingClientRect(), le = target.getBoundingClientRect();
  Object.assign(box.style, { left: r.left - 6 + 'px', top: Math.max(r.top, 8) - 6 + 'px', width: r.width + 12 + 'px', height: Math.min(r.height, innerHeight - 40) + 12 + 'px', opacity: 1 });
  Object.assign(cur.style, { left: le.left + Math.min(le.width, 60) + 'px', top: le.top + le.height / 2 + 'px' });
};
const unpoint = () => { box.style.opacity = 0; };

// ---------------------------------------------------------------- voices
const enVoice = () => { const v = speechSynthesis.getVoices(); return v.find((x) => /Mark/.test(x.name)) || v.find((x) => /en-IN/i.test(x.lang)) || v.find((x) => /^en/i.test(x.lang)); };
const narrate = (t) => new Promise((ok) => {
  if (S.stop) return ok();
  cap.style.display = 'block'; cap.innerHTML = t;
  const u = new SpeechSynthesisUtterance(t.replace(/<[^>]+>/g, '')); const v = enVoice(); if (v) u.voice = v; u.rate = 1.0;
  let done = false; const fin = () => { if (!done) { done = true; ok(); } };
  u.onend = fin; u.onerror = fin; speechSynthesis.speak(u); setTimeout(fin, 1500 + t.length * 80);
});
const ttsCache = new Map();
const tts = (text, lang) => {
  const k = lang + '|' + text;
  if (!ttsCache.has(k)) ttsCache.set(k, fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ text, lang }) }).then((r) => (r.ok ? r.blob() : null)).then((b) => (b ? URL.createObjectURL(b) : null)).catch(() => null));
  return ttsCache.get(k);
};
let audio = null;
const playVoice = async (text, lang, caller) => {
  if (S.stop) return;
  const url = await tts(text, lang);
  if (!url) { await wait(800 + text.length * 45); return; } // no Sarvam: pause as if spoken
  await new Promise((ok) => {
    audio = new Audio(url);
    if (caller) { audio.preservesPitch = false; audio.playbackRate = 0.84; } // a lower voice for the caller
    audio.onended = ok; audio.onerror = ok; audio.play().catch(ok);
  });
};

// ---------------------------------------------------------------- the call
const ANSWERS = {
  language: 'हिंदी',
  name: 'मेरा नाम अमित यादव है',
  area: 'वाकड',
  work: 'सिक्योरिटी गार्ड',
  pick: 'एक',
  shift: 'हाँ, रात की ड्यूटी चलेगी',
  aadhaar: 'हाँ, है',
  age: 'बत्तीस साल',
  readback: 'हाँ, सब ठीक है',
  pay: 'सोलह हज़ार',
  join: 'कल से',
  other_roles: 'हाँ, हाउसकीपिंग भी कर लूँगा',
  questions: 'हफ्ते में छुट्टी मिलेगी?',
  terms: 'हाँ, ठीक है',
  pool: 'हाँ',
  heard: 'व्हाट्सऐप ग्रुप पे देखा',
  slot: 'हाँ, सोमवार ठीक है',
};
const answerFor = (step, botText, tries) => {
  if (/^q\d/.test(step)) return /society|सोसाइटी|सोसायटी/i.test(botText) ? 'हाँ, एक साल हिंजवडी की एक सोसाइटी में गेट पर था' : 'हाँ, दो साल एक मॉल में गार्ड था';
  if (step === 'slot' && tries > 0) return tries > 1 ? 'हाँ' : 'पहला वाला';
  return ANSWERS[step] || 'हाँ';
};
// What the narrator adds, once, after Riya finishes the line for that step.
const ASIDE = {
  readback: 'The must-haves are read back, so a mishearing is fixed on the call, not by a recruiter later.',
  terms: 'His question was answered only from the job record. Now the pay, the shift and no fee are read word for word, and his yes is saved with the time.',
};
const addBubble = (who, o, e) => {
  root.querySelectorAll('.kw-b.now').forEach((x) => x.classList.remove('now'));
  const d = document.createElement('div'); d.className = 'kw-b now' + (who === 'w' ? ' w' : '');
  d.innerHTML = `<div class="o"></div>${e ? '<div class="e"></div>' : ''}`;
  d.querySelector('.o').textContent = o; if (e) d.querySelector('.e').textContent = e;
  $('kw-log').appendChild(d); d.scrollIntoView({ block: 'end', behavior: 'smooth' });
};
const post = (u, b, h = {}) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, credentials: 'same-origin', body: JSON.stringify(b || {}) }).then((r) => r.json());

async function runCall() {
  $('kw-call').style.display = 'flex'; $('kw-log').innerHTML = ''; unpoint(); cap.style.display = 'none';
  Object.values(ANSWERS).forEach((a) => tts(a, 'hi')); // fetch the caller's lines while the call rings
  const s = await post('/api/line/quickstaff/try', {});
  S.callId = s.id; const H = { 'x-call-token': s.token };
  let v = await post(`/api/sessions/${s.id}/answer`, {}, H);
  $('kw-st').textContent = 'Riya, Kaamyab · on the call';
  let bots = v.lastBot ? [v.lastBot] : [];
  let lastStep = null, tries = 0, guard = 0, asked = {};
  while (!S.stop && guard++ < 40) {
    for (const b of bots) {
      addBubble('b', b.text, b.text_en);
      const next = tts(b.text, v.lang); // start Riya's voice as soon as the line shows
      await next; await playVoice(b.text, v.lang, false);
    }
    const step = v.step;
    $('kw-stp').textContent = step ? step.replace('_', ' ') : '';
    if (v.done || step === 'end') break;
    if (ASIDE[step] && !asked[step]) { asked[step] = true; await narrate(ASIDE[step]); cap.style.display = 'none'; }
    tries = step === lastStep ? tries + 1 : 0; lastStep = step;
    const say = answerFor(step, bots.map((b) => b.text_en || '').join(' '), tries);
    if (/society/i.test(bots.map((b) => b.text_en || '').join(' ')) && !asked.own) { asked.own = true; await narrate('That is the question the agency typed in English, asked in Hindi.'); cap.style.display = 'none'; }
    await wait(300);
    addBubble('w', say);
    await playVoice(say, 'hi', true);
    const t = await post(`/api/sessions/${s.id}/turn`, { text: say, confidence: 0.93 }, H);
    if (t.error) { addBubble('b', t.error); break; }
    v = t; bots = (t.newMessages || []).filter((m) => m.speaker !== 'worker');
  }
  $('kw-st').textContent = 'Call ended';
  await wait(1200);
  $('kw-call').style.display = 'none';
}

// ---------------------------------------------------------------- the walkthrough
const STEPS = [
  // 1. Today
  { path: '/admin/today' },
  { find: 'Your hiring line', box: card, say: "Small staffing agencies in Pune fill security, housekeeping and waiter jobs for their clients. This is QuickStaff's hiring line. One number for every job, answered every time, in Hindi, Marathi or English, day or night." },
  { find: 'calls came while your office was closed', box: (e) => card(e), say: 'This week, eighteen calls came while the office was closed. Nobody at the desk would have picked them up. Kaamyab answered every one.' },
  { find: 'Hire without making a single screening call', box: card, say: 'Hiring without a single screening call. The agency posts a job and shares one number where it already advertises. Kaamyab interviews every caller. The recruiter only meets the shortlist, and every candidate comes with two scores: fit and intent.' },
  { find: 'Needs you', box: card, say: 'The recruiter only steps in when a person is needed: a caller who asked for a human, an unclear answer, or a network worker who said yes.' },
  // 2. Post a job
  { path: '/admin/jobs/new' },
  { find: 'The job', box: card, say: "Let's post a job. Four fields: role, area, pay and shift. Security guard in Wakad, sixteen thousand a month, night shift. The role fills in the usual hours and the requirements." },
  { find: 'Requirements', box: card, say: 'Each requirement is a must or a nice to have. A no on a must fails the caller. A no on a nice to have only lowers the rank.' },
  { find: 'Your questions', box: card, before: async () => {
      // The input sits right beside the "Add" button of Your questions (never the Client field).
      const add = await until(() => [...document.querySelectorAll('main button')].find((x) => x.textContent.trim() === 'Add'));
      let inp = null; for (let x = add?.parentElement; x && !inp; x = x.parentElement) inp = x.querySelector('input:not([type="number"]):not([type="checkbox"]):not([type="radio"]), textarea');
      if (inp && add) { inp.scrollIntoView({ block: 'center' }); inp.focus(); setVal(inp, 'Have you worked in a residential society before?'); await wait(600); add.click(); await wait(400); }
    }, say: 'The agency can add its own question in English. Kaamyab asks it in Hindi or Marathi.' },
  { find: 'What Kaamyab asks every caller', box: card, say: 'On the right, exactly what the voice agent asks every caller, in order. About three and a half minutes.' },
  { find: 'Publish job', box: (e) => e.closest('button') || e, say: 'One click on publish, and the job is live on the hiring line.', after: async () => {
      click([...document.querySelectorAll('button')].find((b) => /^Publish job/.test(b.textContent.trim())));
      await until(() => /\/admin\/jobs\/[^/]+\/share/.test(location.pathname), 10000);
      S.jobId = (location.pathname.match(/\/admin\/jobs\/([^/]+)\/share/) || [])[1] || null;
      await wait(900);
    } },
  // 3. Share job
  { find: 'Your hiring line', box: card, say: 'The job is live on the same number. Workers never need a job ID. Kaamyab asks where they live and what work they want, and reads the matching jobs, newest first.' },
  { find: 'Post in WhatsApp groups', box: card, say: "A ready message for WhatsApp groups, in Marathi, Hindi and English. It says no fee, because fake job agents charging a registration fee is what these workers fear most. Let's call it." },
  // 4. The call
  { run: runCall },
  // 5. Applicants and scorecard
  { path: () => `/admin/jobs/${S.jobId || 'job-214'}/candidates` },
  { find: 'Amit Yadav', box: (e) => e.closest('li, tr, a, button') || card(e), say: 'Back on the dashboard. Amit is already here, shortlisted, with an interview booked. Nobody at the agency picked up the phone.', after: async () => {
      if (S.callId && S.jobId) await go(`/admin/jobs/${S.jobId}/candidates/${S.callId}`); else click(leaf('Amit Yadav')?.closest('li, tr, a, button'));
      await wait(1200);
    } },
  { find: 'Interview scheduled', box: (e) => e.parentElement?.parentElement || e, say: 'His scorecard. Shortlisted, the must-haves he meets, and the interview he booked on the call.' },
  { find: 'Fit', box: (e) => e.closest('.sc-scores') || card(e), say: 'Fit is the must-haves he meets. Intent is six signals from his answers: wants this job, can start this week, accepts the pay, asked a question, finished the call, open to other work. The AI only talks and writes down answers. Our engine decides, with plain rules and a test for every decision.' },
  { find: 'The call', box: card, say: 'And the full call, in Hindi with English beside it, for anyone who wants to check.' },
  // 6. Where to share
  { path: () => `/admin/jobs/${S.jobId || 'job-214'}/share` },
  { find: 'Best places to share, by kind of work', box: card, say: 'Every caller is asked where they got the number. So the agency learns where each kind of worker looks: guards on WhatsApp groups, warehouse pickers from posters at the gate.' },
  // 7. Network
  { path: '/admin/leads' },
  { find: 'Kaamyab leads', box: (e) => e.parentElement || e, say: 'Now the paid part. Agencies told us they will pay when time is short: a new site where they have no base, Diwali when guards go home, twenty bouncers for one event.' },
  { find: 'Pick workers', box: (e) => card(e), say: 'Every worker who called Kaamyab and agreed to hear about other jobs is in the network. The agency picks workers by role and when they last checked in. Kaamyab calls each one and checks they are still free. Only a yes unlocks the name and number, and only a yes is charged.' },
  { find: 'Worker', box: (e) => e.closest('table') || card(e), say: 'Each worker with their area, expected pay and when they last checked in, and no phone number until they say yes.' },
  // 8. Close
  { path: '/admin/today' },
  { find: 'Your hiring line', box: card, say: 'One number, answered day and night, in the worker’s language. Every caller interviewed and scored. Every call grows the network that fills the next urgent job.' },
];

async function runAll() {
  S.stop = false; play.style.display = 'none'; stopB.style.display = 'block';
  for (const s of STEPS) {
    if (S.stop) break;
    if (s.path) { await go(typeof s.path === 'function' ? s.path() : s.path); continue; }
    if (s.run) { await s.run(); continue; }
    if (s.before) { await s.before(); await wait(600); }
    const e = await find(s.find, 8000);
    if (e) {
      const c = s.box ? s.box(e) : e;
      c.scrollIntoView({ block: 'center', behavior: 'smooth' }); await wait(800);
      point(e, c);
    }
    await narrate(s.say); await wait(250);
    if (s.after) await s.after();
  }
  unpoint(); cap.textContent = S.stop ? 'Stopped.' : 'End of the demo.';
  stopB.style.display = 'none'; play.textContent = 'Play again'; play.style.display = 'block';
}
play.onclick = () => runAll();
stopB.onclick = () => { S.stop = true; speechSynthesis.cancel(); audio?.pause(); $('kw-call').style.display = 'none'; };
window.__kaamyabDemo = { S, STEPS };
