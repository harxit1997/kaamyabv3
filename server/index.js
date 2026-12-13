// Kaamyab server: JSON API + the built React app, on one port (3000).
// Starts with no .env and no keys ("Demo mode"); seeds demo data on first start.
//
// Two logins:
//  - /api/admin/*  recruiter (admin) only: dashboard, jobs, posting jobs, scorecards.
//  - /api/w/*      workers (end users): browse jobs in their language, opt in, see their applications.
//  - /api/sessions/:id/*  the screening call itself: its worker (or the admin) only.

import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adminLangMiddleware } from './admin-lang.js';
import * as live from './live.js';

// Optional local .env (never required). Docker passes env vars directly.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(join(root, '.env'))) {
  for (const line of readFileSync(join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

// On Render the public https address is known without setting it by hand.
if (!process.env.PUBLIC_URL?.trim() && process.env.RENDER_EXTERNAL_URL) process.env.PUBLIC_URL = process.env.RENDER_EXTERNAL_URL;

const { seedIfEmpty, topUpDemo } = await import('./seed.js');
const svc = await import('./service.js');
const auth = await import('./auth.js');
const providers = await import('./providers/index.js');
const { AREAS, areaName } = await import('./engine/areas.js');
const { PERKS, ROLES, t, roleName, LANGS } = await import('./engine/i18n.js');
const store = await import('./db.js');
const { AGENCY } = await import('./seed-data.js');
const { attachRealtime } = await import('./realtime.js');
const phone = await import('./phone.js');
const line = await import('./voice-line.js');
const agency = await import('./agency.js');
const net = await import('./network.js');
const billing = await import('./billing.js');
const shops = await import('./shop.js');
const confirm = await import('./confirm-calls.js');
const { outboundAllowed, webhookToken: phoneWebhookToken } = await import('./providers/sarvam-phone.js');

// Hosted Postgres (DATABASE_URL): load the saved copy before seeding, so a redeploy keeps its data.
const { createPgStore, pgConfigured } = await import('./pg-store.js');
const pgStore = pgConfigured() ? createPgStore({ db: store.db }) : null;
if (pgStore) {
  try {
    const had = await pgStore.restore();
    console.log(had ? `Database: loaded ${pgStore.status().restoredRows} rows from Postgres.` : 'Database: Postgres is empty; the first save will copy this data there.');
  } catch (e) {
    console.error(`[db] ${e.message}`);
    console.error('[db] Not starting, so nothing can overwrite the saved data. Check DATABASE_URL, or unset it to use SQLite only.');
    process.exit(1);
  }
}
await seedIfEmpty();
topUpDemo();
// Roles agencies added on Post a job join the built-in ones (after Postgres restored them).
const customRoles = await import('./custom-roles.js');
customRoles.loadCustomRoles();
if (pgStore) {
  await pgStore.save();
  pgStore.start();
  const shutdown = async (sig) => {
    console.log(`[db] ${sig}: saving to Postgres before exit`);
    try { await Promise.race([pgStore.close(), new Promise((r) => setTimeout(r, 8000))]); } finally { process.exit(0); }
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}
store.purgeExpiredSessions();
// The agency shows the real Sarvam number once one is set, so the share kit and job links give
// workers the number that actually answers.
{
  const real = process.env.SARVAM_VA_AGENT_NUMBER?.replace(/\D/g, '').slice(-10);
  const ag = real ? net.getAgency(process.env.ADMIN_AGENCY?.trim() || 'quickstaff') : null;
  if (ag && ag.hiring_number?.replace(/\D/g, '').slice(-10) !== real) {
    net.updateAgency(ag.id, { hiring_number: `+91 ${real.slice(0, 5)} ${real.slice(5)}` });
  }
}
// Render's free plan sleeps after 15 minutes without traffic, and a sleeping app misses the start of
// a phone call (Sarvam waits at most 10 s for a tool). A ping every 10 minutes keeps it awake.
// KEEP_AWAKE=off turns it off.
if (process.env.RENDER && process.env.PUBLIC_URL && process.env.KEEP_AWAKE !== 'off') {
  const ping = () => fetch(`${process.env.PUBLIC_URL.replace(/\/+$/, '')}/api/status`).catch(() => {});
  setInterval(ping, 10 * 60 * 1000).unref();
}

const app = express();
app.disable('x-powered-by');
// Behind Render's proxy the worker's real IP is in X-Forwarded-For: trust exactly one proxy hop
// there (or when TRUST_PROXY=1). Locally it stays off, so nobody can fake an IP to dodge the limits.
const trustHops = Number.parseInt(process.env.TRUST_PROXY ?? (process.env.RENDER ? '1' : '0'), 10);
if (trustHops > 0) app.set('trust proxy', trustHops);
const { createLimiter } = await import('./limits.js');
const callLimiter = createLimiter();
// Webhook signatures are over the exact bytes Sarvam sent, so keep them for /api/webhooks/*.
app.use(express.json({ limit: '1mb', verify: (req, res, buf) => { if (req.originalUrl.startsWith('/api/webhooks/')) req.rawBody = buf.toString('utf8'); } }));
app.use(auth.loadAuth);

const wrap = (fn) => (req, res) => {
  Promise.resolve(fn(req, res)).catch((e) => {
    const status = e.status || 500;
    if (status >= 500) console.error(e.message);
    res.status(status).json({ error: status >= 500 && !e.status ? 'Something went wrong' : e.message });
  });
};
const langOf = (req) => (LANGS.includes(req.query.lang) ? req.query.lang : req.user?.lang || 'hi');

// ------------------------------------------------------------------ public

app.get('/api/status', (req, res) => {
  const s = providers.status();
  const ready = line.inboundReady();
  s.inbound = ready;
  s.services.inbound = { configured: ready, label: ready ? 'Hiring line (Sarvam number, inbound calls)' : 'not set up', missing: line.inboundMissing(), uses: "Workers call the agency's number; Sarvam's agent relays Kaamyab's engine turn by turn" };
  s.services.outbound = { allow: process.env.OUTBOUND_ALLOW?.trim() === '*' ? 'any number' : process.env.OUTBOUND_ALLOW?.trim() ? `${process.env.OUTBOUND_ALLOW.split(',').length} listed number(s)` : 'none (calls run in the browser)' };
  s.services.database = pgStore ? { configured: true, label: 'Hosted Postgres (SQLite working copy)', ...pgStore.status() } : { configured: false, label: 'SQLite file in DATA_DIR', uses: 'Set DATABASE_URL to keep data in hosted Postgres across restarts' };
  res.json(s);
});
app.get('/api/agency', (req, res) => res.json(AGENCY));
app.get('/api/areas', (req, res) => res.json(AREAS.map((a) => ({ key: a.key, en: a.en, hi: a.hi, mr: a.mr })).sort((a, b) => a.en.localeCompare(b.en))));
app.get('/api/perks', (req, res) => res.json(Object.entries(PERKS).map(([key, label]) => ({ key, ...label }))));
// For one agency: its own added questions are included, other agencies' are not.
const roleList = (agencyId) => Object.entries(ROLES).filter(([key]) => !key.startsWith('_')).map(([key, r]) => ({ key, name: r.name, description: r.description, defaults: r.defaults, questions: customRoles.questionsFor(key, agencyId), trade: !!r.trade, custom: !!r.custom }));
app.get('/api/roles',(req, res) => res.json(Object.entries(ROLES).filter(([key]) => !key.startsWith('_')).map(([key, r]) => ({ key, name: r.name, description: r.description, defaults: r.defaults, questions: (r.questions || []).filter((q) => !q.agency), trade: !!r.trade }))));

// ------------------------------------------------------------------ admin login

app.get('/api/auth/admin/me', (req, res) => {
  const acct = auth.adminAccount();
  res.json({ admin: req.admin, demoHint: acct.usingDefaults ? { email: acct.email, password: acct.password } : null });
});
app.post('/api/auth/admin/login', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const locked = auth.adminLockMinutes(ip);
  if (locked) return res.status(429).json({ error: `Too many wrong attempts. Try again in ${locked} min.` });
  const ok = auth.checkAdmin(req.body?.email, req.body?.password);
  const left = auth.recordAdminAttempt(ip, ok);
  if (!ok) {
    const msg = left > 0 ? `Wrong email or password. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong attempts. Try again in 10 min.';
    return res.status(left > 0 ? 401 : 429).json({ error: msg });
  }
  auth.startSession(res, 'admin', 'admin');
  res.json({ admin: { email: auth.adminAccount().email } });
});
app.post('/api/auth/admin/logout', (req, res) => {
  auth.endSession(req, res, 'admin');
  res.json({ ok: true });
});

// ------------------------------------------------------------------ worker login (mobile number + one-time code)

app.get('/api/auth/user/me', (req, res) => res.json({ user: auth.publicUser(req.user) }));
app.post('/api/auth/user/start', (req, res) => {
  const phone = auth.normalizePhone(req.body?.phone);
  if (!phone) return res.status(400).json({ error: 'bad_phone' });
  try {
    // No SMS provider in the prototype: the code is shown on screen as a demo code.
    res.json({ phone, ...auth.startOtp(phone) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message, retryIn: e.retryIn });
  }
});
app.get('/api/me', auth.requireUser, (req, res) => {
  res.json({ user: auth.publicUser(req.user), since: req.user.created_at, jobsPicked: store.listCandidatesForUser(req.user.id).length });
});
app.post('/api/auth/user/verify', wrap((req, res) => {
  const phone = auth.normalizePhone(req.body?.phone);
  if (!phone) return res.status(400).json({ error: 'bad_phone' });
  auth.verifyOtp(phone, req.body?.code);
  const user = auth.loginWorker({ phone, name: req.body?.name, lang: req.body?.lang });
  auth.startSession(res, 'user', user.id);
  res.json({ user: auth.publicUser(user) });
}));
app.post('/api/auth/user/logout', (req, res) => {
  auth.endSession(req, res, 'user');
  res.json({ ok: true });
});
app.post('/api/me/lang', auth.requireUser, (req, res) => {
  if (!LANGS.includes(req.body?.lang)) return res.status(400).json({ error: 'bad_lang' });
  store.updateUser(req.user.id, { lang: req.body.lang });
  res.json({ user: auth.publicUser(store.getUser(req.user.id)) });
});

// ------------------------------------------------------------------ worker app

app.get('/api/w/jobs', auth.requireUser, wrap((req, res) => res.json(svc.workerJobs(req.user, langOf(req)))));
app.get('/api/w/jobs/:id', auth.requireUser, wrap((req, res) => res.json(svc.workerJob(req.params.id, req.user, langOf(req)))));
app.post('/api/w/jobs/:id/apply', auth.requireUser, wrap((req, res) => {
  const id = svc.applyToJob({ jobId: req.params.id, user: req.user, lang: LANGS.includes(req.body?.lang) ? req.body.lang : req.user.lang });
  res.status(201).json({ sessionId: id });
}));
app.get('/api/w/applications', auth.requireUser, wrap((req, res) => res.json(svc.userApplications(req.user, langOf(req)))));

// ------------------------------------------------------------------ the screening call (its worker or the admin)

const callAccess = (req, res, next) => {
  if (!req.user && !req.admin && !svc.callTokenOf(req)) return res.status(401).json({ error: 'Please log in' });
  if (!svc.canAccessCall(req.params.id, req)) return res.status(404).json({ error: 'Call not found' });
  next();
};
app.get('/api/sessions/:id', callAccess, wrap((req, res) => res.json(svc.sessionView(req.params.id))));
// Answering the call decides once whether it is a live (Sarvam) call or a Demo-mode call: over the
// per-IP or daily limit, or with the Sarvam credit used up, it runs in Demo mode instead of failing.
app.post('/api/sessions/:id/answer', callAccess, wrap((req, res) => {
  const c = store.getCandidate(req.params.id);
  let demo = null;
  if (c?.status === 'calling' && providers.sarvamConfigured()) {
    demo = providers.liveAvailable() ? callLimiter.take(req.ip || req.socket.remoteAddress || 'unknown') : 'credit_used_up';
  }
  res.json(svc.answerCall(req.params.id, Date.now(), { demo }));
}));
app.post('/api/sessions/:id/decline', callAccess, wrap((req, res) => res.json(svc.declineCall(req.params.id))));
app.post('/api/sessions/:id/slot', callAccess, wrap((req, res) => res.json(svc.chooseSlot(req.params.id, Number(req.body?.index)))));
app.post('/api/sessions/:id/accept', callAccess, wrap((req, res) => res.json(svc.acceptOffer(req.params.id, String(req.body?.jobId || '')))));
// Real phone call instead of the in-app call (Sarvam Voice Agents, when set up).
app.post('/api/sessions/:id/phone', callAccess, wrap(async (req, res) => {
  if (!providers.phoneConfigured()) return res.status(503).json({ error: 'Phone calls are not set up' });
  res.json(await phone.startPhoneCall(req.params.id, providers.placePhoneCall));
}));
// Sarvam posts the end-of-call result here. The token in the URL is an HMAC we gave Sarvam for this call.
app.post('/api/webhooks/sarvam-voice/:id', wrap(async (req, res) => {
  if (!providers.verifyPhoneWebhook(req.params.id, req.query.token)) return res.status(401).json({ error: 'Bad token' });
  const result = phone.applyPhoneResult(req.params.id, req.body || {});
  res.json({ ok: true, ...result });
  if (result.applied && result.outcome !== 'callback' && providers.llmConfigured()) improveSummary(req.params.id);
}));
// ------------------------------------------------------------------ hiring line (public)
// The job link workers get on WhatsApp: /j/:slug/:number. "Give a missed call" and "Call me" make the
// line call them back about that job: a real phone call when the Sarvam line is set up, otherwise
// the call opens right here in the browser (Demo mode).
app.get('/api/line/:slug/jobs/:num', wrap((req, res) => res.json(agency.jobLink(req.params.slug, req.params.num, langOf(req), req.query.ref || null))));
app.post('/api/line/:slug/jobs/:num/call', wrap(async (req, res) => {
  const b = req.body || {};
  const lang = LANGS.includes(b.lang) ? b.lang : 'mr';
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const limited = providers.sarvamConfigured() ? callLimiter.take(ip) : null;
  const { id, job } = agency.requestCall(req.params.slug, req.params.num, { phone: b.phone, lang, ref: typeof b.ref === 'string' ? b.ref.slice(0, 12) : null, channel: b.kind === 'missed_call' ? 'missed_call' : 'call_me' });
  if (!limited && line.inboundReady() && providers.phoneConfigured()) {
    try {
      await line.dialOut(id, providers.placePhoneCall);
      return res.status(201).json({ id, job, dialing: true });
    } catch (e) {
      console.error('Could not ring the worker:', e.message);
    }
  }
  if (limited) store.updateCandidate(id, { state: { ...store.getCandidate(id).state, demo: limited } });
  res.status(201).json({ id, job, dialing: false, token: svc.callToken(id) });
}));
// "Call the line" from the agency screens or the demo: an in-browser call to the hiring line.
app.post('/api/line/:slug/try', wrap((req, res) => {
  const a = net.getAgencyBySlug(req.params.slug);
  if (!a) return res.status(404).json({ error: 'Not found' });
  const id = svc.startLineCall({ agencyId: a.id, lang: LANGS.includes(req.body?.lang) ? req.body.lang : null, channel: 'inbound_call' });
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const limited = providers.sarvamConfigured() ? callLimiter.take(ip) : null;
  if (limited) store.updateCandidate(id, { state: { ...store.getCandidate(id).state, demo: limited } });
  res.status(201).json({ id, token: svc.callToken(id) });
}));

// ------------------------------------------------------------------ real phone line (Sarvam number)
// Sarvam's agent calls these tools; the engine decides every word. See docs/sarvam-inbound.md.
const phoneOpts = () => {
  if (!providers.liveAvailable()) return {};
  return providers.conversationMode() === 'llm'
    ? { translate: providers.translateToEnglish, converse: providers.converseTurn, understand: providers.understandTurn, speak: providers.speakTurn() }
    : { translate: providers.translateToEnglish, agent: providers.callAgent() };
};
app.post('/api/voice/sarvam/start', wrap(async (req, res) => {
  line.checkToolKey(req);
  const b = req.body || {};
  // A confirm call (cf-...): the confirm engine runs it instead of the interview.
  if (confirm.isConfirmId(b.call_id)) {
    const out = confirm.startCall(String(b.call_id), { interactionId: b.interaction_id ? String(b.interaction_id).slice(0, 120) : null });
    return res.json({ call_id: out.call.id, first_message: out.say, language: { hi: 'Hindi', mr: 'Marathi', en: 'English' }[out.call.lang] || 'Hindi', caller_known: true });
  }
  res.json(line.startPhone(b));
}));
app.post('/api/voice/sarvam/turn', wrap(async (req, res) => {
  line.checkToolKey(req);
  if (confirm.isConfirmId(req.body?.call_id)) {
    const out = confirm.turn(String(req.body.call_id), { said: req.body.said ?? req.body.text });
    return res.json({ say: out.say, done: out.done, language: { hi: 'Hindi', mr: 'Marathi', en: 'English' }[out.call.lang] || 'Hindi', step: out.call.state?.step || 'end' });
  }
  const out = await line.phoneTurn(req.body || {}, Date.now(), phoneOpts());
  res.json(out);
  if (out.done && req.body?.call_id && providers.llmConfigured()) improveSummary(String(req.body.call_id));
}));
// End of a confirm call (docs/sarvam-confirm-calls.md). The token is the HMAC we gave Sarvam for this call.
app.post('/api/webhooks/sarvam-confirm/:id', wrap((req, res) => {
  if (!providers.verifyPhoneWebhook(req.params.id, req.query.token)) return res.status(401).json({ error: 'Bad token' });
  res.json({ ok: true, call: confirm.endFromWebhook(req.params.id, req.body || {}).status });
}));
app.post('/api/webhooks/sarvam-inbound', wrap(async (req, res) => {
  line.checkWebhook(req);
  // A stored webhook on the agent gets confirm calls too: route them by the call id in the variables.
  const cfId = req.body?.final_agent_variables?.call_id;
  if (confirm.isConfirmId(cfId) && confirm.getCall(cfId)) return res.json({ ok: true, call: confirm.endFromWebhook(cfId, req.body).status });
  res.json(line.endPhone(req.body || {}));
}));

app.post('/api/sessions/:id/turn', callAccess, wrap(async (req, res) => {
  const b = req.body || {};
  const input = {
    text: typeof b.text === 'string' ? b.text.slice(0, 500) : '',
    text_en: typeof b.text_en === 'string' ? b.text_en.slice(0, 500) : undefined,
    confidence: typeof b.confidence === 'number' ? b.confidence : undefined,
    silence: !!b.silence,
    action: ['yes', 'no', 'human'].includes(b.action) ? b.action : undefined,
  };
  // A Demo-mode call (over a limit, or the credit ran out) uses the rules and templates only: no Sarvam calls.
  const live = providers.liveAvailable() && !store.getCandidate(req.params.id)?.state?.demo;
  const translate = live ? providers.translateToEnglish : null;
  // LLM mode: one Sarvam chat call per turn, the engine decides. Rules mode: rules + the AI agent on a miss.
  const llm = live && providers.conversationMode() === 'llm';
  const opts = !live ? {} : llm ? { translate, converse: providers.converseTurn, understand: providers.understandTurn, speak: providers.speakTurn() } : { translate, agent: providers.callAgent() };
  const view = await svc.submitTurn(req.params.id, input, opts);
  res.json(view);
  if (view.done && providers.llmConfigured()) improveSummary(req.params.id);
}));

/** Optional: let the LLM rewrite the one-line summary after the call. Rules stay as the fallback. */
async function improveSummary(id) {
  const c = store.getCandidate(id);
  if (!c?.scorecard) return;
  const detail = svc.candidateDetail(id);
  const text = await providers.writeSummary(c.scorecard, detail.job);
  if (text) store.updateCandidate(id, { summary: text });
}

// Voice (Live mode only), for logged-in callers.
// A job-link caller has no login but holds a token for their call (X-Call-Id + X-Call-Token).
const anyLogin = (req, res, next) => (req.user || req.admin || svc.callTokenOk(String(req.get('x-call-id') || req.query.cid || ''), req.get('x-call-token') || req.query.t) ? next() : res.status(401).json({ error: 'Please log in' }));
app.post('/api/stt', anyLogin, express.raw({ type: () => true, limit: '8mb' }), wrap(async (req, res) => {
  if (!providers.liveAvailable()) return res.status(503).json({ error: 'Sarvam voice not available' });
  const lang = LANGS.includes(req.query.lang) ? req.query.lang : 'hi';
  if (!req.body?.length) return res.json({ text: '', text_en: null, confidence: 0 });
  res.json(await providers.speechToText(req.body, req.headers['content-type'] || 'audio/webm', lang));
}));
// Streaming voice: MP3 starts playing while Bulbul is still generating (an <audio> element plays it progressively).
app.get('/api/tts/stream', anyLogin, async (req, res) => {
  if (!providers.liveAvailable()) return res.status(503).json({ error: 'Sarvam voice not available' });
  const lang = LANGS.includes(req.query.lang) ? req.query.lang : 'hi';
  const text = String(req.query.text || '').slice(0, 2400).trim();
  if (!text) return res.status(400).json({ error: 'Nothing to say' });
  const ctrl = new AbortController();
  res.on('close', () => ctrl.abort());
  res.set({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  try {
    await providers.streamSpeech(text, lang, (chunk) => res.write(chunk), ctrl.signal);
    res.end();
  } catch (e) {
    if (!res.headersSent) res.status(e.status || 502).json({ error: e.message });
    else res.end();
  }
});
app.post('/api/tts', anyLogin, wrap(async (req, res) => {
  if (!providers.liveAvailable()) return res.status(503).json({ error: 'Sarvam voice not available' });
  const lang = LANGS.includes(req.body?.lang) ? req.body.lang : 'hi';
  const audio = await providers.textToSpeech(String(req.body?.text || '').slice(0, 2400), lang);
  res.set('Content-Type', 'audio/wav').set('Cache-Control', 'no-store').send(audio);
}));

// ------------------------------------------------------------------ admin (recruiter)

const admin = express.Router();
admin.use(auth.requireAdmin);
admin.use(adminLangMiddleware); // X-Admin-Lang: agency screens in en, hi or mr (server/admin-lang.js)
admin.get('/jobs', wrap((req, res) => res.json(svc.jobsOverview())));
admin.get('/jobs/:id/dashboard', wrap((req, res) => res.json(svc.jobDashboard(req.params.id))));
// CSV of every candidate for one job (optionally one status). Opens in Excel with Hindi/Marathi intact.
admin.get('/jobs/:id/candidates.csv', wrap((req, res) => {
  const status = ['fit', 'review', 'rematched', 'callback', 'not_fit'].includes(req.query.status) ? req.query.status : null;
  const csv = svc.jobCandidatesCsv(req.params.id, status);
  const day = new Date().toISOString().slice(0, 10);
  res.set('Content-Type', 'text/csv; charset=utf-8')
    .set('Content-Disposition', `attachment; filename="kaamyab-${req.params.id}${status ? `-${status}` : ''}-candidates-${day}.csv"`)
    .set('Cache-Control', 'no-store')
    .send(csv);
}));
// Post a job: the built-in roles plus the ones agencies added. A new role is typed in English or
// Devanagari; with a Sarvam key the other spellings are filled in (otherwise all three use what was typed).
admin.get('/roles', (req, res) => res.json(roleList(AG())));
admin.post('/roles', wrap(async (req, res) => {
  const typed = String(req.body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const found = customRoles.findRoleByName(typed);
  if (found) return res.json({ ...roleList(AG()).find((r) => r.key === found), created: false });
  const deva = /[ऀ-ॿ]/.test(typed);
  const live = providers.liveAvailable();
  const name = deva
    ? { en: live ? await providers.translateText(typed, 'hi', 'en').catch(() => '') : '', hi: typed, mr: typed }
    : { en: typed, hi: live ? await providers.transliterate(typed, 'hi').catch(() => '') : '', mr: live ? await providers.transliterate(typed, 'mr').catch(() => '') : '' };
  if (!name.en) name.en = typed;
  const { key, created } = customRoles.addCustomRole(AG(), name);
  res.status(created ? 201 : 200).json({ ...roleList(AG()).find((r) => r.key === key), created });
}));
// An agency's own role question, typed in English, Hindi or Marathi. With a Sarvam key it is
// translated into the other two so every caller hears it in their language.
admin.post('/roles/:key/questions', wrap(async (req, res) => {
  const typed = String(req.body?.text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const deva = /[ऀ-ॿ]/.test(typed);
  const from = deva ? (['hi', 'mr'].includes(req.get('X-Admin-Lang')) ? req.get('X-Admin-Lang') : 'hi') : 'en';
  const live = providers.liveAvailable();
  const say = async (to) => (to === from ? typed : live ? await providers.translateText(typed, from, to).catch(() => '') : '');
  const text = { en: await say('en'), hi: await say('hi'), mr: await say('mr') };
  if (!text.en) text.en = typed;
  const q = customRoles.addRoleQuestion(AG(), req.params.key, text);
  res.status(201).json(q);
}));
admin.delete('/roles/:key/questions/:id', wrap(async (req, res) => {
  res.json(customRoles.deleteRoleQuestion(AG(), req.params.key, req.params.id));
}));
admin.post('/jobs', wrap(async (req, res) => {
  const body = req.body || {};
  // With a Sarvam key, fill in any missing Hindi / Marathi version of the recruiter's note.
  if (providers.liveAvailable() && body.notes && typeof body.notes === 'object' && body.notes.en?.trim()) {
    for (const l of ['hi', 'mr']) {
      if (!body.notes[l]?.trim()) body.notes[l] = await providers.translateText(body.notes.en, 'en', l).catch(() => '');
    }
  }
  const job = svc.createJob({ ...body, agency_id: AG() });
  res.status(201).json({ id: job.id, number: job.number, workerPath: `/jobs/${job.id}` });
}));
// Typing Hindi or Marathi on an English keyboard (Post a job): one romanised word or phrase -> Devanagari.
// Without the Sarvam key it answers 503 and the screen says so; typing in Devanagari directly still works.
const translitCache = new Map();
admin.post('/transliterate', wrap(async (req, res) => {
  const lang = String(req.body?.lang || '');
  const text = String(req.body?.text || '').trim().slice(0, 200);
  if (!['hi', 'mr'].includes(lang)) return res.status(400).json({ error: 'lang must be hi or mr' });
  if (!text) return res.json({ text: '' });
  if (!providers.liveAvailable()) return res.status(503).json({ error: 'key not set' });
  const key = lang + '|' + text.toLowerCase();
  if (!translitCache.has(key)) {
    const out = await providers.transliterate(text, lang);
    if (!out) return res.status(502).json({ error: 'No answer from Sarvam' });
    if (translitCache.size > 5000) translitCache.clear();
    translitCache.set(key, out);
  }
  res.json({ text: translitCache.get(key) });
}));
// "Auto-translate" on the New job screen: English note -> Hindi and Marathi.
admin.post('/translate', wrap(async (req, res) => {
  if (!providers.liveAvailable()) return res.status(503).json({ error: 'Sarvam voice not available' });
  const text = String(req.body?.text || '').trim().slice(0, 300);
  if (!text) return res.status(400).json({ error: 'Nothing to translate' });
  const [hi, mr] = await Promise.all([providers.translateText(text, 'en', 'hi'), providers.translateText(text, 'en', 'mr')]);
  res.json({ hi, mr });
}));
admin.post('/jobs/:id/status', wrap((req, res) => res.json(svc.setJobOpen(req.params.id, !!req.body?.open))));
admin.get('/candidates/:id', wrap((req, res) => res.json(svc.candidateDetail(req.params.id))));
admin.post('/candidates/:id/decision', wrap((req, res) => res.json(svc.recruiterDecision(req.params.id, req.body || {}))));
admin.get('/workers/count', (req, res) => res.json({ count: store.userCount() }));
// "What candidates hear" preview on the New job screen.
admin.get('/preview', (req, res) => {
  const role = ROLES[req.query.role] ? req.query.role : 'picker';
  const area = AREAS.some((a) => a.key === req.query.area) ? req.query.area : 'hadapsar';
  const lang = LANGS.includes(req.query.lang) ? req.query.lang : 'hi';
  const sampleName = { hi: 'रवि', mr: 'रवी', en: 'Ravi' };
  const vars = (l) => ({ name: sampleName[l], company: AGENCY.name, role: roleName(role, l), area: areaName(area, l) });
  res.json({ text: t('greet', lang, vars(lang)), text_en: t('greet', 'en', vars('en')), lang });
});
// v3 agency screens. One admin login = one agency (ADMIN_AGENCY, default QuickStaff).
const AG = () => process.env.ADMIN_AGENCY?.trim() || 'quickstaff';
const baseUrl = (req) => (process.env.PUBLIC_URL?.trim().replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}`);
admin.get('/agency', wrap((req, res) => res.json({ ...agency.agencyInfo(AG()), tryJob: agency.agencyJobs(AG()).filter((j) => j.status === 'open').sort((a, b) => Number(b.number) - Number(a.number)).find((j) => j.role_key === 'security_guard')?.number || agency.agencyJobs(AG()).find((j) => j.status === 'open')?.number || '', line: { ready: line.inboundReady(), number: process.env.SARVAM_VA_AGENT_NUMBER || null } })));
admin.get('/today', wrap((req, res) => res.json(agency.today(AG()))));
// Live engine: what the engine does on every call of this agency, as it happens (server-sent events).
admin.get('/live', live.sseHandler(() => AG()));
admin.post('/parse-listing', wrap((req, res) => res.json(agency.parseListing(req.body?.text))));
admin.get('/jobs/:id/share', wrap((req, res) => res.json(agency.shareKit(AG(), req.params.id, Date.now(), baseUrl(req)))));
admin.get('/jobs/:id/candidates', wrap((req, res) => res.json(agency.candidatesForJob(AG(), req.params.id))));
admin.post('/jobs/:id/seen', wrap((req, res) => res.json(agency.markSeen(AG(), req.params.id))));
admin.get('/board', wrap((req, res) => res.json(agency.jobsBoard(AG()))));
admin.get('/trades', wrap((req, res) => res.json({ ...net.tradeLeads(AG(), { trade: req.query.trade || null, kind: ['skilled', 'unskilled'].includes(req.query.kind) ? req.query.kind : 'all' }), contacts: billing.contactsView(AG()), phoneLine: phoneLine() })));
admin.get('/scorecards/:id', wrap((req, res) => res.json(agency.scorecard(AG(), req.params.id, { recordings: line.recordingsReady() }))));
admin.get('/leads/summary', wrap((req, res) => res.json(net.leadSummary(AG()))));
admin.get('/jobs/:id/soft-leads', wrap((req, res) => res.json({ ...net.softLeads(AG(), req.params.id), billing: net.billingSummary(AG()), contacts: billing.contactsView(AG()), phoneLine: phoneLine() })));
admin.post('/jobs/:id/lead-requests', wrap(async (req, res) => {
  const ids = Array.isArray(req.body?.workerIds) ? req.body.workerIds.map(String) : [];
  if (!ids.length) return res.status(400).json({ error: 'Pick at least one worker' });
  // Workers from the Kaamyab network need a contact each (server/billing.js).
  const made = billing.callLeads(AG(), req.params.id, ids);
  const browser = await callMadeLeads(AG(), made, req);
  res.status(201).json({ requested: made.length, skipped: ids.length - made.length, browser });
}));
admin.get('/jobs/:id/lead-requests', wrap((req, res) => res.json({ job: agency.candidatesForJob(AG(), req.params.id).job, list: net.leadRequestsForJob(AG(), req.params.id), billing: net.billingSummary(AG()), phoneLine: phoneLine() })));
// One worker's history with this agency: their calls, Kaamyab's calls for you, jobs joined.
admin.get('/workers/:id/history', wrap((req, res) => res.json(net.workerHistory(AG(), req.params.id))));
// Ring the worker (again) for a lead still waiting: the short availability call.
admin.post('/lead-requests/:id/dial', wrap(async (req, res) => res.json(await dialLead(AG(), req.params.id, req))));
admin.get('/lead-requests/:id/contact', wrap((req, res) => res.json(net.revealContact(AG(), req.params.id))));
// No phone call: run the lead's availability call here, the recruiter answering as the worker.
admin.post('/lead-requests/:id/play', wrap((req, res) => res.json(playLead(AG(), req.params.id))));
// Confirm calls: the agency ticks applications and Kaamyab calls each worker to check they applied
// and are still free (server/confirm-calls.js, engine/confirm.js). A real call goes out from the one
// registered agent number when the line is set up and the number is in OUTBOUND_ALLOW; otherwise
// the call waits for the recruiter to run it in the browser.
const canPhone = (p) => line.inboundReady() && providers.phoneConfigured() && outboundAllowed(p);
async function dialConfirm(id, req) {
  try {
    await confirm.dial(id, providers.placePhoneCall, { publicUrl: baseUrl(req), webhookToken: phoneWebhookToken });
  } catch (e) {
    console.error('Confirm call failed:', e.message);
    confirm.fallBackToBrowser(id, e.message);
  }
}
const phoneLine = () => line.inboundReady() && providers.phoneConfigured();
// Lead calls (Hire from the network, Kaamyab leads for agencies and shops): each lead gets the short
// availability call (engine/confirm.js, kind 'lead'). A real call when the line is set up and the
// number is in OUTBOUND_ALLOW; otherwise it waits to be run in the browser ("Play the call (demo)").
/** Starts Kaamyab's call to each picked worker. Returns the leads that cannot go out on the phone line
 * (no line, or a number not in OUTBOUND_ALLOW): the agency plays those in the browser (demo). */
async function callMadeLeads(agencyId, made, req) {
  const browser = [];
  for (const lr of made) {
    const call = confirm.createLeadCall(agencyId, lr.id, { canPhone });
    if (call.mode === 'phone') await dialConfirm(call.id, req);
    else browser.push({ leadRequestId: lr.id, workerId: lr.worker_id });
  }
  return browser;
}
function waitingLead(agencyId, id) {
  const lr = net.getLeadRequest(id);
  if (!lr || lr.agency_id !== agencyId) throw Object.assign(new Error('Not found'), { status: 404 });
  if (lr.status !== 'calling') throw Object.assign(new Error('This lead already has an answer'), { status: 409 });
  return lr;
}
async function dialLead(agencyId, id, req) {
  const lr = waitingLead(agencyId, id);
  const call = confirm.createLeadCall(agencyId, lr.id, { canPhone });
  if (call.mode !== 'phone') {
    confirm.fallBackToBrowser(call.id, phoneLine() ? 'This number is not in OUTBOUND_ALLOW' : 'The phone line is not set up');
    return { ok: false, reason: phoneLine() ? 'not_allowed' : 'not_set_up' };
  }
  await dialConfirm(call.id, req);
  const after = confirm.getCall(call.id);
  return { ok: after.mode === 'phone', reason: after.mode === 'phone' ? null : line.dialFailure({ message: after.note }) };
}
function playLead(agencyId, id) {
  const lr = waitingLead(agencyId, id);
  return { call: { id: confirm.createLeadCall(agencyId, lr.id, { canPhone: () => false }).id } };
}
// Browser mode: the recruiter (or shop owner) plays the worker's side of the same call.
function runConfirm(agencyId, id, body, first) {
  const call = confirm.callFor(agencyId, id);
  if (call.mode !== 'browser') throw Object.assign(new Error('This call is on the phone'), { status: 409 });
  const b = body || {};
  const out = first ? confirm.startCall(call.id)
    : confirm.turn(call.id, b.action === 'human' ? { action: 'human' } : b.silence ? {} : { text: typeof b.text === 'string' ? b.text.slice(0, 500) : '', confidence: 0.95 });
  return { say: out.say, done: out.done, call: out.call };
}
admin.post('/jobs/:id/confirm-calls', wrap(async (req, res) => {
  const ids = Array.isArray(req.body?.candidateIds) ? req.body.candidateIds.map(String) : [];
  if (!ids.length) return res.status(400).json({ error: 'Pick at least one worker' });
  const out = confirm.createCalls(AG(), req.params.id, ids, { canPhone });
  for (const c of out.created) if (c.mode === 'phone') await dialConfirm(c.id, req);
  res.status(201).json({ created: out.created.length, phone: out.created.filter((c) => confirm.getCall(c.id).mode === 'phone').length, skipped: out.skipped });
}));
admin.get('/jobs/:id/confirm-calls', wrap((req, res) => {
  confirm.expireStale();
  res.json({ list: confirm.listForJob(AG(), req.params.id), phoneReady: line.inboundReady() && providers.phoneConfigured() });
}));
// Browser mode: the recruiter plays the worker's side of the same call.
admin.post('/confirm-calls/:id/start', wrap((req, res) => {
  const call = confirm.callFor(AG(), req.params.id);
  if (call.mode !== 'browser') return res.status(409).json({ error: 'This call is on the phone' });
  const out = confirm.startCall(call.id);
  res.json({ say: out.say, done: out.done, call: out.call });
}));
admin.post('/confirm-calls/:id/turn', wrap((req, res) => {
  const call = confirm.callFor(AG(), req.params.id);
  if (call.mode !== 'browser') return res.status(409).json({ error: 'This call is on the phone' });
  const b = req.body || {};
  const out = confirm.turn(call.id, b.action === 'human' ? { action: 'human' } : b.silence ? {} : { text: typeof b.text === 'string' ? b.text.slice(0, 500) : '', confidence: 0.95 });
  res.json({ say: out.say, done: out.done, call: out.call });
}));
admin.post('/confirm-calls/:id/retry', wrap(async (req, res) => {
  const call = confirm.requeue(AG(), req.params.id);
  if (canPhone(call.phone) && call.mode === 'phone') await dialConfirm(call.id, req);
  res.json(confirm.getCall(call.id));
}));
admin.post('/candidates/:id/joined', wrap((req, res) => res.json(net.markJoined(AG(), req.params.id))));
admin.get('/placements', wrap((req, res) => res.json(net.placementsView(AG()))));
admin.post('/placements/:id/check-in', wrap((req, res) => res.json(net.recordCheckIn(AG(), req.params.id, { stillWorking: !!req.body?.stillWorking, issue: req.body?.issue ? String(req.body.issue).slice(0, 200) : null }))));
admin.get('/billing', wrap((req, res) => res.json(net.billingSummary(AG()))));
// Packs: the agency pays for shortlisted candidates (server/billing.js). Recorded only for now.
admin.get('/plan', wrap((req, res) => res.json(billing.planView(AG()))));
admin.post('/plan', wrap((req, res) => res.json(billing.choosePack(AG(), String(req.body?.pack || '')))));
// Contacts for calling workers from the Kaamyab network. Recorded only for now.
admin.post('/contacts', wrap((req, res) => res.json(billing.buyContacts(AG(), String(req.body?.plan || '')))));
admin.get('/callers', wrap((req, res) => res.json(agency.allCallers(AG(), { q: req.query.q }))));
// The call recording, fetched from Sarvam's Analytics API (never stored here).
admin.get('/candidates/:id/recording', wrap(async (req, res) => {
  const c = store.getCandidate(req.params.id);
  const rec = await line.fetchRecording(c?.phone_call?.interaction_id);
  if (!rec) return res.status(404).json({ error: 'No recording for this call' });
  res.set('Content-Type', rec.type).set('Cache-Control', 'private, max-age=3600').send(rec.body);
}));
// What to paste into the Sarvam agent (prompt, tools, webhook, hours). Contains no secrets.
admin.get('/phone-line', (req, res) => res.json({ ready: line.inboundReady(), missing: line.inboundMissing(), recordings: line.recordingsReady(), number: process.env.SARVAM_VA_AGENT_NUMBER || null, setup: line.agentSetup() }));
app.use('/api/admin', admin);

// ------------------------------------------------------------------ shops (small businesses)
// Mobile number + code, like the worker app; the first time also the shop name and area.
// Two screens only: Kaamyab leads and Plans (server/shop.js).

const shopOf = (req) => { const a = req.shopId ? net.getAgency(req.shopId) : null; return shops.isShop(a) ? a : null; };
app.get('/api/auth/shop/me', (req, res) => res.json({ shop: shops.publicShop(shopOf(req)) }));
app.post('/api/auth/shop/start', (req, res) => {
  const phone = auth.normalizePhone(req.body?.phone);
  if (!phone) return res.status(400).json({ error: 'bad_phone' });
  try {
    // Codes for shops are kept apart from workers' codes for the same number.
    const r = auth.startOtp(`shop:${phone}`);
    res.json({ phone, demoCode: r.demoCode, resendIn: r.resendIn, isNew: !shops.shopByPhone(phone) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message, retryIn: e.retryIn });
  }
});
app.post('/api/auth/shop/verify', wrap((req, res) => {
  const phone = auth.normalizePhone(req.body?.phone);
  if (!phone) return res.status(400).json({ error: 'bad_phone' });
  let shop = shops.shopByPhone(phone);
  // A new shop sends its name and area with the code; check them before using up the code.
  if (!shop && !(String(req.body?.name || '').trim() && req.body?.areaKey)) return res.status(400).json({ error: 'shop_details_required' });
  auth.verifyOtp(`shop:${phone}`, req.body?.code);
  if (!shop) shop = shops.createShop({ phone, name: req.body.name, areaKey: req.body.areaKey, owner: req.body.owner });
  auth.startSession(res, 'shop', shop.id);
  res.json({ shop: shops.publicShop(shop) });
}));
app.post('/api/auth/shop/logout', (req, res) => {
  auth.endSession(req, res, 'shop');
  res.json({ ok: true });
});

const shopApi = express.Router();
shopApi.use((req, res, next) => {
  req.shop = shopOf(req);
  if (!req.shop) return res.status(401).json({ error: 'Shop login required' });
  next();
});
shopApi.use(adminLangMiddleware);
shopApi.get('/me', (req, res) => res.json(shops.publicShop(req.shop)));
shopApi.get('/trades', wrap((req, res) => res.json({ ...shops.shopLeads(req.shop.id, ['skilled', 'unskilled'].includes(req.query.kind) ? req.query.kind : 'all'), phoneLine: phoneLine() })));
shopApi.post('/calls', wrap(async (req, res) => {
  const r = shops.shopCalls(req.shop.id, { needed: req.body?.needed, groups: req.body?.groups });
  await callMadeLeads(req.shop.id, r.made, req);
  res.status(201).json({ requested: r.requested, skipped: r.skipped });
}));
// Call results (shop only): everyone Kaamyab called for the shop, and one call in full.
shopApi.get('/call-results', wrap((req, res) => res.json({ ...shops.callResults(req.shop.id), phoneLine: phoneLine() })));
shopApi.get('/call-results/:id', wrap((req, res) => res.json({ ...shops.callResult(req.shop.id, req.params.id), phoneLine: phoneLine() })));
shopApi.post('/lead-requests/:id/play', wrap((req, res) => res.json(playLead(req.shop.id, req.params.id))));
shopApi.post('/lead-requests/:id/dial', wrap(async (req, res) => res.json(await dialLead(req.shop.id, req.params.id, req))));
shopApi.post('/confirm-calls/:id/start', wrap((req, res) => res.json(runConfirm(req.shop.id, req.params.id, req.body, true))));
shopApi.post('/confirm-calls/:id/turn', wrap((req, res) => res.json(runConfirm(req.shop.id, req.params.id, req.body, false))));
shopApi.get('/plan', wrap((req, res) => res.json(shops.shopPlan(req.shop.id))));
shopApi.post('/contacts', wrap((req, res) => { billing.buyContacts(req.shop.id, String(req.body?.plan || '')); res.json(shops.shopPlan(req.shop.id)); }));
shopApi.post('/demo-reset', wrap((req, res) => { const r = shops.resetDemoWorker(req.shop.id); res.json({ ...shops.shopPlan(req.shop.id), reset: r }); }));
app.use('/api/shop', shopApi);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// ------------------------------------------------------------------ frontend

const dist = join(root, 'web', 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  // The page itself is never cached, so a new build shows on the next load (its assets are hashed).
  app.get('*', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(join(dist, 'index.html')));
} else {
  app.get('*', (req, res) => res.status(200).type('html').send(
    '<!doctype html><meta charset="utf-8"><title>Kaamyab</title><body style="font-family:sans-serif;padding:40px">' +
    '<h1>Kaamyab API is running</h1><p>The web app is not built yet. Run <code>npm run build</code>, or use <code>npm run dev:web</code> for development.</p></body>',
  ));
}

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => {
  const s = providers.status();
  const acct = auth.adminAccount();
  console.log(`Kaamyab running on http://localhost:${port}  (${s.mode === 'live' ? 'Live voice' : 'Demo mode'})`);
  console.log(`  Workers: http://localhost:${port}/   Admin: http://localhost:${port}/admin${acct.usingDefaults ? `  (demo login ${acct.email} / ${acct.password})` : ''}`);
});
attachRealtime(server, { auth, svc, store, providers });
// Cache the "one second" filler voice in the background (a no-op once cached, or with no key).
import('./tts-warm.js').then((m) => m.warmTts(providers)).catch(() => {});
