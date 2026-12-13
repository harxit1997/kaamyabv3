// Application logic shared by the HTTP API and the seeder: applying, the call lifecycle,
// saving turns and producing the recruiter's scorecard.

import { reqLang } from './admin-lang.js';
import { tx, txStored, langName } from './admin-text.js';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import * as store from './db.js';
import { AGENCY } from './seed-data.js';
import { AREA_BY_KEY, areaName, distanceKm } from './engine/areas.js';
import { DAY_KEYS, PERKS, ROLES, roleName, shiftText, slotText, slotShort, LANGS, offDaysText, workDaysOf, daysText, datesText } from './engine/i18n.js';
import { createState, findOffers, pauseAfterAnswer, PROGRESS_STEPS, progressOf, promptFor, respond, start } from './engine/interview.js';
import { buildScorecard, summarize } from './engine/scorecard.js';
import { STEP_OF_SLOT, applySpoken, buildSpeakContext, buildTurnContext, checkReply, checkSpoken, composeReply, currentJob, validateTurn } from './engine/conversation.js';
import { buildUnderstandContext, validateUnderstand } from './engine/understand.js';
import { extractName, extractYesNo, soundsLikeQuestion } from './engine/extract.js';
import { latinName } from './engine/romanize.js';
import { fitScore, intentScore } from './engine/scores.js';
import * as net from './network.js';
import * as live from './live.js';
import { areaNames, endEvents, jobBrief, turnEvents } from './engine/trace.js';

/** Who a call is, for the Live engine log (the phone is masked there). */
function liveCall(c, state = c.state) {
  return { id: c.id, kind: state?.flow === 'line' ? 'line' : 'app', name: c.name && c.name !== 'Caller' ? c.name : '', phone: c.phone };
}
const liveAgency = (c) => c.agency_id || 'quickstaff';
const saidData = (msgs) => ({ lines: msgs.map((m) => ({ text: m.text, en: m.text_en || null, agent: m.agent?.type || null })) });

// ------------------------------------------------------------------ jobs

/** Attaches the role questions (in all three languages) to a stored job. */
export function hydrateJob(job) {
  if (!job) return null;
  if (Array.isArray(job.questions) && job.questions.length) return job;
  const bank = Object.values(ROLES).flatMap((r) => r.questions);
  const questions = (job.question_ids || []).map((id) => bank.find((q) => q.id === id)).filter(Boolean);
  return { ...job, questions };
}

export function allJobs() {
  return store.listJobs().map(hydrateJob);
}

export function findJob(id) {
  return hydrateJob(store.getJob(id));
}

/** Engine context: the job, the agency's open and closed jobs (other agencies' jobs are never offered). */
export function ctxFor(jobId, agencyId = null) {
  const every = allJobs();
  const job = every.find((j) => j.id === jobId);
  const agency = agencyId || job?.agency_id || 'quickstaff';
  const jobs = every.filter((j) => (j.agency_id || 'quickstaff') === agency);
  const a = net.getAgency(agency);
  return { job, jobs, agency: a ? { ...AGENCY, name: a.name, city: a.city, phone: a.hiring_number } : AGENCY };
}

/**
 * The recruiter's free-text note in the worker's language when we have it, otherwise the
 * closest one we have. Older jobs stored a plain string (treated as English).
 */
function notesFor(job, lang) {
  const n = typeof job.notes === 'string' ? { en: job.notes } : job.notes || {};
  const order = [lang, 'en', 'hi', 'mr'];
  const notesLang = order.find((l) => n[l]?.trim()) || null;
  return { notes: notesLang ? n[notesLang] : '', notesLang, notesAll: { en: n.en || '', hi: n.hi || '', mr: n.mr || '' } };
}

export function jobSummary(job, lang = 'en', homeKey = null) {
  if (!job) return null;
  return {
    id: job.id,
    role: roleName(job.role_key, lang),
    roleEn: roleName(job.role_key, 'en'),
    area: areaName(job.area_key, lang),
    areaEn: areaName(job.area_key, 'en'),
    address: job.address,
    shift: shiftText(job, lang),
    shiftEn: shiftText(job, 'en'),
    shiftType: job.shift_type,
    pay: job.pay,
    pf: job.pf,
    languages: job.languages,
    km: homeKey ? distanceKm(AREA_BY_KEY[homeKey], AREA_BY_KEY[job.area_key]) : null,
    description: ROLES[job.role_key]?.description?.[lang] || ROLES[job.role_key]?.description?.en || '',
    descriptionEn: ROLES[job.role_key]?.description?.en || '',
    perks: (job.perks || []).filter((k) => PERKS[k]).map((k) => PERKS[k][lang] || PERKS[k].en),
    perkKeys: (job.perks || []).filter((k) => PERKS[k]),
    ...notesFor(job, lang),
    daysPerWeek: workDaysOf(job).length,
    workDays: workDaysOf(job),
    offDays: offDaysText(job, lang),
    openings: job.openings || null,
    status: job.status,
    number: job.number || null,
    client: job.client || null,
    agencyId: job.agency_id || 'quickstaff',
    interviewAt: job.interview_at || job.address,
    days: daysText(job, lang),
    daysEn: daysText(job, 'en'),
    maxKm: job.max_km || 10,
    ageMin: job.age_min || 18,
    ageMax: job.age_max || null,
    siteType: job.site_type || null,
    duration: job.duration || 'permanent',
    startDate: job.start_date || null,
    endDate: job.end_date || null,
    dates: datesText(job, lang),
    datesEn: datesText(job, 'en'),
    payUnit: job.pay_unit || 'month',
    weeklyOff: job.weekly_off ?? null,
    esic: job.esic ?? null,
    insurance: job.insurance ?? null,
    room: job.room ?? null,
    food: job.food ?? null,
    trade: !!ROLES[job.role_key]?.trade,
    mustHaves: job.must_haves || {},
  };
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 1 to 4 interview slots like "tue 10:00", unique, in the order the recruiter gave them. */
function cleanSlots(raw) {
  const list = (Array.isArray(raw) ? raw : [])
    .map((s) => String(s).trim().toLowerCase())
    .filter((s) => { const [d, t] = s.split(' '); return DAY_KEYS.includes(d) && HHMM.test(t || ''); });
  const unique = [...new Set(list)].slice(0, 4);
  if (!unique.length) throw httpError(400, 'Add at least one interview slot');
  return unique;
}

/** Working days as Mon..Sun keys (at least one). Accepts an explicit list or, for old clients, a count. */
function cleanWorkDays(raw, count) {
  if (Array.isArray(raw)) {
    const days = DAY_KEYS.filter((d) => raw.includes(d));
    if (!days.length) throw httpError(400, 'Pick at least one working day');
    return days;
  }
  return DAY_KEYS.slice(0, Math.min(7, Math.max(1, Math.round(Number(count) || 6))));
}

/** The next free 3-digit job number for an agency (214, 215, ...). */
export function nextJobNumber(agencyId) {
  const used = allJobs().filter((j) => (j.agency_id || 'quickstaff') === agencyId).map((j) => Number(j.number)).filter(Number.isFinite);
  return String(Math.max(100, ...used) + 1);
}

function level(v, dflt) {
  if (v === 'preferred') return 'preferred';
  if (v === undefined || v === null) return dflt;
  return v === true || v === 'must';
}

export function createJob(input) {
  const role = ROLES[input.role_key];
  if (!role) throw httpError(400, 'Unknown role');
  if (!AREA_BY_KEY[input.area_key]) throw httpError(400, 'Unknown area');
  const languages = (input.languages || []).filter((l) => LANGS.includes(l));
  if (!languages.length) throw httpError(400, 'Pick at least one language');
  const base = `${input.role_key.replace(/_/g, '-')}-${input.area_key}`;
  let id = base;
  for (let i = 2; store.getJob(id); i++) id = `${base}-${i}`;
  const questionIds = (input.question_ids || []).filter((q) => role.questions.some((x) => x.id === q)).slice(0, 3);
  const job = {
    id,
    role_key: input.role_key,
    area_key: input.area_key,
    address: String(input.address || (String(input.client || '').trim() ? `${String(input.client).trim()}, ${AREA_BY_KEY[input.area_key].en}` : `${role.name.en} site, ${AREA_BY_KEY[input.area_key].en}`)).slice(0, 120),
    shift_type: input.shift_type === 'night' ? 'night' : 'day',
    shift_start: /^\d{2}:\d{2}$/.test(input.shift_start) ? input.shift_start : role.defaults.shift_start,
    shift_end: /^\d{2}:\d{2}$/.test(input.shift_end) ? input.shift_end : role.defaults.shift_end,
    pay: Math.max(0, Math.round(Number(input.pay) || role.defaults.pay)),
    pf: !!input.pf,
    slots: cleanSlots(input.slots),
    // One role question keeps the call near 3 minutes; the agency can pick up to three.
    question_ids: questionIds.length ? questionIds : role.questions.slice(0, 1).map((q) => q.id),
    languages,
    perks: (Array.isArray(input.perks) ? input.perks : []).filter((k) => PERKS[k]).slice(0, 12),
    notes: Object.fromEntries(['en', 'hi', 'mr'].map((l) => [l, String((typeof input.notes === 'string' ? (l === 'en' ? input.notes : '') : input.notes?.[l]) || '').trim().slice(0, 300)])),
    work_days: cleanWorkDays(input.work_days, input.days_per_week),
    days_per_week: cleanWorkDays(input.work_days, input.days_per_week).length,
    openings: Math.min(500, Math.max(1, Math.round(Number(input.openings) || 1))),
    // Each requirement is true (must), 'preferred' (a no only lowers the rank) or false (not asked).
    must_haves: {
      distance: level(input.must_haves?.distance, true),
      shift: level(input.must_haves?.shift, true),
      aadhaar: level(input.must_haves?.aadhaar, true),
      age: level(input.must_haves?.age, true),
      read: level(input.must_haves?.read, false),
      police: level(input.must_haves?.police, false),
    },
  };
  // What the owner of a guard agency asked for: the kind of site sets the usual hours, PF and days off.
  job.site_type = ['society', 'company', 'shop'].includes(input.site_type) ? input.site_type : null;
  job.duration = ['permanent', 'temporary', 'event'].includes(input.duration) ? input.duration : 'permanent';
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  job.start_date = job.duration === 'permanent' ? null : iso(input.start_date);
  job.end_date = job.duration === 'permanent' ? null : iso(input.end_date) || job.start_date;
  if (job.duration !== 'permanent' && !job.start_date) throw httpError(400, 'Pick the dates for a short-term job');
  if (job.end_date && job.start_date && job.end_date < job.start_date) throw httpError(400, 'The end date is before the start date');
  job.pay_unit = input.pay_unit === 'day' ? 'day' : 'month';
  for (const k of ['weekly_off', 'esic', 'insurance', 'room', 'food', 'overtime_paid']) job[k] = typeof input[k] === 'boolean' ? input[k] : null;
  // v3: the agency, its client, a 3-digit job number callers can say, and the read-back facts.
  // Empty, null or not a number is "not set" (Number(null) is 0, which would clamp to the minimum).
  const int = (v, lo, hi) => (v !== null && v !== undefined && String(v).trim() !== '' && Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : null);
  job.agency_id = String(input.agency_id || 'quickstaff');
  job.number = nextJobNumber(job.agency_id);
  job.client = String(input.client || '').trim().slice(0, 80) || null;
  job.interview_at = String(input.interview_at || '').trim().slice(0, 120) || null;
  job.days_month = int(input.days_month, 1, 31);
  job.max_km = int(input.max_km, 1, 60) || 10;
  job.age_min = int(input.age_min, 18, 70) || 18;
  job.age_max = int(input.age_max, 18, 70);
  if (job.age_max && job.age_max < job.age_min) job.age_max = null;
  job.listing = String(input.listing || '').slice(0, 2000) || null;
  // A shop's call request (server/shop.js): used only for its own calls, never listed for workers.
  if (input.private) { job.private = true; job.needed = input.needed || null; }
  store.insertJob(job);
  return findJob(id);
}

// ------------------------------------------------------------------ candidates and calls

export function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

/**
 * A logged-in worker opts in to a job. Kaamyab then calls them in their chosen language.
 * Re-tapping a job they already applied to returns the same application, unless the earlier
 * attempt ended without an interview (missed call, not fit), in which case they can try again.
 */
export function applyToJob({ jobId, user, lang }, now = Date.now()) {
  const job = findJob(jobId);
  if (!job || job.status !== 'open' || job.private) throw httpError(404, 'Job not found');
  if (!user) throw httpError(401, 'Please log in');
  const existing = store.findApplication(user.id, job.id);
  if (existing && !['callback', 'not_fit'].includes(existing.status)) return existing.id;
  const wanted = lang || user.lang;
  const callLang = job.languages.includes(wanted) ? wanted : job.languages[0];
  const id = randomUUID().slice(0, 8);
  store.insertCandidate({
    id, user_id: user.id, name: user.name, phone: user.phone, lang: callLang, job_id: job.id, status: 'calling', applied_at: now,
    state: createState({ job, lang: callLang, name: user.name }),
  });
  return id;
}

/** True when this login may see this call (its worker, or the admin). */
export function canAccessCall(id, req) {
  if (req.admin) return true;
  const c = store.getCandidate(id);
  if (c && callTokenOk(id, callTokenOf(req))) return true;
  return !!(c && req.user && c.user_id === req.user.id);
}

// A hiring-line call taken in the browser (job link page) has no login: it carries a token for that
// one call instead, signed with a secret made when the server starts.
const CALL_SECRET = process.env.CALL_TOKEN_SECRET?.trim() || randomBytes(24).toString('hex');
export const callToken = (id) => createHmac('sha256', CALL_SECRET).update(`call:${id}`).digest('hex').slice(0, 32);
export function callTokenOk(id, token) {
  if (typeof token !== 'string' || token.length !== 32) return false;
  return timingSafeEqual(Buffer.from(callToken(id)), Buffer.from(token));
}
export function callTokenOf(req) {
  const h = req.headers?.['x-call-token'];
  if (typeof h === 'string') return h;
  const m = String(req.url || '').match(/[?&]t=([a-f0-9]{32})/);
  return m ? m[1] : null;
}

/** Open jobs for the worker app, in the worker's language, with their application status. */
export function workerJobs(user, lang) {
  const mine = user ? store.listCandidatesForUser(user.id) : [];
  return allJobs()
    .filter((j) => j.status === 'open' && !j.private)
    .map((j) => {
      const app = mine.find((c) => c.job_id === j.id);
      return { ...jobSummary(j, lang), callLanguage: j.languages.includes(lang) ? lang : j.languages[0], application: app ? applicationBrief(app, lang) : null };
    })
    .reverse(); // newest first
}

export function workerJob(id, user, lang) {
  const j = findJob(id);
  if (!j || j.private) throw httpError(404, 'Job not found');
  const app = user ? store.findApplication(user.id, j.id) : null;
  return { ...jobSummary(j, lang), callLanguage: j.languages.includes(lang) ? lang : j.languages[0], application: app ? applicationBrief(app, lang) : null };
}

function applicationBrief(c, lang) {
  const target = findJob(c.rematch_job_id || c.job_id);
  return {
    id: c.id,
    status: c.status,
    slot: c.slot,
    slotLabel: slotText(c.slot, lang),
    retryAt: c.retry_at,
    target: target ? { id: target.id, role: roleName(target.role_key, lang), area: areaName(target.area_key, lang) } : null,
    appliedAt: c.applied_at,
  };
}

/** "My jobs": every application this worker has made. */
export function userApplications(user, lang) {
  return store.listCandidatesForUser(user.id).map((c) => {
    const job = findJob(c.job_id);
    return { ...applicationBrief(c, lang), job: jobSummary(job, lang) };
  });
}

export function setJobOpen(id, open) {
  if (!store.getJob(id)) throw httpError(404, 'Job not found');
  store.setJobStatus(id, open ? 'open' : 'closed');
  return jobsOverview().find((j) => j.id === id);
}

function requireCandidate(id) {
  const c = store.getCandidate(id);
  if (!c) throw httpError(404, 'Call not found');
  return c;
}

/** The candidate picked up: save the greeting. */
export function answerCall(id, now = Date.now(), { demo = null } = {}) {
  const c = requireCandidate(id);
  if (c.status !== 'calling') return sessionView(id);
  const ctx = ctxFor(c.job_id, c.agency_id);
  // demo: why this call runs in Demo mode ('ip_limit', 'daily_limit', 'credit_used_up'), or null.
  const { state, messages } = start(demo ? { ...c.state, demo } : c.state, ctx);
  for (const m of messages) store.insertTurn(id, m, now);
  try {
    const who = liveCall(c, state);
    const open = ctx.jobs.filter((j) => j.status === 'open' && !j.private);
    const newest = [...open].sort((a, b) => String(b.number || '').localeCompare(String(a.number || '')))[0];
    live.emit(liveAgency(c), who, 'call_start', { channel: c.channel || null, known: !!(c.worker_id || (c.phone && net.workerByPhone(c.phone))), lang: state.lang, demo: demo || null, job: state.flow === 'line' ? null : jobBrief(ctx.job) }, now);
    live.emit(liveAgency(c), who, 'jobs_loaded', { open: open.length, newest: jobBrief(newest), preset: jobBrief(ctx.jobs.find((j) => j.id === state.presetJobId)) }, now);
    live.emit(liveAgency(c), who, 'said', saidData(messages), now);
  } catch { /* the log never breaks a call */ }
  store.updateCandidate(id, { status: 'on_call', called_at: now, state, note: `Called ${Math.max(1, Math.round((now - c.applied_at) / 60000))} min after applying` });
  return sessionView(id);
}

/** The candidate declined the call ("call me later"). */
export function declineCall(id, now = Date.now()) {
  const c = requireCandidate(id);
  const retry = new Date(now + 2 * 3600 * 1000);
  store.updateCandidate(id, {
    status: 'callback', called_at: now, ended_at: now, note: 'Declined the call, asked for later',
    retry_at: `${String(retry.getHours()).padStart(2, '0')}:${String(retry.getMinutes()).padStart(2, '0')}`,
    summary: 'Asked to be called later.',
  });
  return sessionView(id);
}

/** The job facts the AI agent may use (always English, plus the raw interview slots). */
function agentJob(job) {
  // No job picked (the general profile): the agent reads the answer without job facts.
  if (!job) return null;
  return { ...jobSummary(job, 'en'), slots: job.slots || [], slotsEn: (job.slots || []).map((s) => slotText(s, 'en')) };
}

/**
 * Runs the rules first. When they could not understand a spoken reply, asks the Sarvam agent to
 * interpret it (or to answer the candidate's question) and replays the turn through the same rules.
 * The engine still makes every decision; the agent only turns free speech into a clear answer.
 */
// Free answers the rules take as they are: a question said there ("do you have any other?") is not one.
const FREE_BEFORE_JOB = new Set(['work', 'prefer', 'g_work', 'g_exp']);

/**
 * Before a job is picked, the rules answered but may not have understood: they said "I don't have
 * that, I will ask" (or asked to say it again), or took a question as a free answer.
 */
function unsureBeforeJob(prev, result, text, ctx) {
  if (currentJob(prev, ctx)) return false;
  const asked = (result.state.answers?.otherQuestions?.length || 0) > (prev.answers?.otherQuestions?.length || 0);
  const unclear = !!result.state.unclearAsked && !prev.unclearAsked;
  const tookQuestion = FREE_BEFORE_JOB.has(prev.step) && result.state.step !== prev.step && soundsLikeQuestion(text);
  return asked || unclear || tookQuestion;
}

async function respondWithAgent(c, input, ctx, agent) {
  // With the agent, a question the rules miss goes to it; without, the rules answer known topics.
  const first = respond(c.state, agent ? { ...input, hasAgent: true } : input, ctx);
  if (!agent || !input.text || input.action) return first;
  if (!first.missed && !unsureBeforeJob(c.state, first, input.text, ctx)) return first;
  const state = c.state;
  const job = agentJob(findJob(state.jobId || c.job_id));
  try {
    // End-of-interview questions: answer from the job's facts instead of "a recruiter will tell you".
    if (state.step === 'questions') {
      const reply = await agent.answerQuestion({ lang: state.lang, question: input.text, job });
      if (!reply) return first;
      // The answer is spoken only if it passes the same checks as every model line (one or two short
      // sentences, the job's own numbers, places and shift); otherwise "I will ask the agency".
      const issues = checkReply(reply.text, { lang: state.lang, job: findJob(state.jobId || c.job_id), state, transcript: input.text });
      if (issues.length) return first;
      const r = respond(state, { ...input, agentReply: reply }, ctx);
      if (r.candidate) r.candidate.agent = { type: 'asked' };
      if (r.messages[0]) r.messages[0].agent = { type: 'answer' };
      return r;
    }
    const lastBot = [...store.listTurns(c.id)].reverse().find((t) => t.speaker === 'bot');
    const a = await agent.interpret({ step: state.step, mode: state.mode, lang: state.lang, question: lastBot?.text || '', reply: input.text, job });
    // Before a job is picked: "do you have any (security) jobs?" goes to the engine as that question,
    // and the job list's "other" or "none" as the words the rules know. The engine decides.
    const replay = a?.type === 'jobs' ? (a.work.length ? `do you have ${a.work.join(' or ')} jobs?` : 'do you have any other jobs?')
      : a?.type === 'answer' && state.step === 'pick' && a.value === 'other' ? 'do you have any other jobs?'
      : a?.type === 'answer' && state.step === 'pick' && a.value === 'none' ? 'none of these' : null;
    if (replay) {
      const r = respond(state, { ...input, text: replay, confidence: Math.min(input.confidence ?? 1, 0.9) }, ctx);
      if (r.missed) return first;
      if (r.candidate) { r.candidate.text = input.text; r.candidate.agent = { type: 'understood', value: replay }; }
      return r;
    }
    if (a?.type === 'answer') {
      // Safety rule: a "no" never becomes a "yes". If the rules heard any no-word (a "haan... nahi"
      // mix is why they missed), the agent's "yes" is not used.
      if (a.value === 'yes') {
        const heard = extractYesNo(input.text);
        if (heard.value === false || (heard.value === null && heard.confidence > 0)) return first;
      }
      const r = respond(state, { ...input, text: a.value, confidence: Math.min(input.confidence ?? 1, 0.9) }, ctx);
      if (r.missed) return first;
      // Keep what the candidate actually said; remember what the agent understood.
      if (r.candidate) {
        r.candidate.text = input.text;
        r.candidate.agent = { type: 'understood', value: a.value };
      }
      for (const ans of Object.values(r.state.answers)) if (ans && typeof ans === 'object' && ans.text === a.value) { ans.text = input.text; ans.agentValue = a.value; }
      return r;
    }
    if (a?.type === 'question' && (state.asides || 0) < 15) {
      // The helper's answer passes the same checks as every model line (the job's own facts only);
      // otherwise the rules' "I will ask the agency" stands. Then "shall we continue?", like a recruiter.
      if (checkReply(a.reply, { lang: state.lang, job: findJob(state.jobId || c.job_id), state, transcript: input.text }).length) return first;
      const paused = { ...state };
      pauseAfterAnswer(paused);
      const prompt = promptFor(paused, ctx);
      const msg = { ...prompt, key: 'agent_answer', text: `${a.reply} ${prompt.text}`, text_en: `${a.reply_en} ${prompt.text_en}`, progress: progressOf(state), agent: { type: 'answer' } };
      const candidate = { ...first.candidate, text_en: input.text_en ?? null, extracted: null, agent: { type: 'question' } };
      return { state: { ...paused, silences: 0, asides: (state.asides || 0) + 1 }, candidate, messages: [msg], done: false, missed: false };
    }
  } catch {
    /* the agent is optional; fall through to the rules' own retry */
  }
  return first;
}

/**
 * LLM conversation mode ("LLM converses, engine decides"): one Sarvam chat call reads the answer in
 * context and proposes slots and a reply; conversation.js checks them; the engine decides. On any
 * failure the turn runs on the rules and templates alone.
 * @returns {{ result, llm }} llm describes what happened (for logs and the eval script)
 */
async function respondWithLlm(c, input, ctx, converse, understand = null) {
  // Hiring-line calls have no job until the caller picks one (language, work, job pick): rules only.
  if (!input.text?.trim() || input.action || input.silence || !currentJob(c.state, ctx)) return { result: respond(c.state, input, ctx), llm: null };
  const context = buildTurnContext(c.state, ctx, store.listTurns(c.id));
  const res = await converse(context, input.text).catch((e) => ({ ok: false, reason: e?.message || 'error', ms: 0 }));
  if (!res.ok) return { result: respond(c.state, input, ctx), llm: { fallback: res.reason, ms: res.ms, sample: res.sample } };
  const turn = validateTurn(res.data, { state: c.state, ctx, transcript: input.text });
  if (!turn) return { result: respond(c.state, input, ctx), llm: { fallback: 'invalid TurnResult', ms: res.ms } };
  // Not an answer and not a job question ("send it on WhatsApp", something unclear): the same
  // understanding as before the job pick ("sorry, I cannot do this; shall we continue?").
  // The interviewer model reads answers; a question about the job is answered by the same checked
  // understanding call as before the pick (it once answered "WhatsApp?" with the food line).
  if (understand && ['OFF_TOPIC', 'UNCLEAR', 'JOB_QUESTION', 'CLARIFICATION_NEEDED'].includes(turn.intent)) {
    const out = await respondWithUnderstanding(c, input, ctx, understand);
    // An answer after all (a vague area, say): the interviewer model's reading below stands.
    if (!['ANSWER', 'UNCLEAR'].includes(out.llm?.understood?.kind)) return out;
  }
  const result = respond(c.state, { ...input, turn }, ctx);
  const spoken = composeReply(c.state, result, turn, ctx);
  result.messages = spoken.messages;
  // What the recruiter's transcript shows ("AI understood: Hadapsar", "AI answer from job facts").
  const stepSlot = Object.entries(STEP_OF_SLOT).find(([, step]) => step === c.state.step)?.[0];
  const used = stepSlot && turn.slots[stepSlot] && result.candidate?.extracted?.value != null && result.state.step !== c.state.step;
  if (used && result.candidate) result.candidate.agent = { type: 'understood', value: String(result.candidate.extracted.value) };
  if (turn.intent === 'JOB_QUESTION' && spoken.used && result.messages[0]) result.messages[0].agent = { type: 'answer' };
  return { result, llm: { ms: res.ms, intent: turn.intent, topic: turn.topic, slots: turn.slots, rejected: turn.rejected, replyIssues: turn.replyIssues, spoken: spoken.used, raw: res.data } };
}

/**
 * One understanding call for this turn, then the engine. On any failure the rules run alone.
 * @returns {{ result, llm }}
 */
async function respondWithUnderstanding(c, input, ctx, understand) {
  const job = currentJob(c.state, ctx);
  // The picked job; at the job list, the jobs read out ("is there food in this job?"); else all open jobs.
  const listed = c.state.step === 'pick' ? (c.state.picks || []).map((pid) => ctx.jobs.find((j) => j.id === pid)).filter(Boolean) : [];
  const jobs = job ? [job] : listed.length ? listed : ctx.jobs.filter((j) => j.status === 'open' && !j.private && (!j.languages || j.languages.includes(c.state.lang)));
  const lastBot = [...store.listTurns(c.id)].reverse().find((t) => t.speaker === 'bot');
  const uc = buildUnderstandContext(c.state, ctx, { question: lastBot?.text || '', jobs });
  const res = await understand(uc, input.text).catch((e) => ({ ok: false, reason: e?.message || 'error', ms: 0 }));
  const u = res.ok ? validateUnderstand(res.data, uc, input.text) : null;
  if (!u) return { result: respond(c.state, input, ctx), llm: { fallback: res.ok ? 'invalid label' : res.reason, ms: res.ms } };
  let result = respond(c.state, { ...input, understood: u }, ctx);
  // An answer the rules could not read ("main security ka kaam karta tha" at the work question): the
  // model's plain reading goes through the same rules. The caller's own words stay on the record.
  // Never at the language or job pick ("yes" to a list of two is not a choice the model may make),
  // the area (a guessed place is confirmed by the rules) or a role question, and a "no" never becomes
  // a "yes" (the same safety rule as everywhere).
  const heardNo = extractYesNo(input.text).value === false || (extractYesNo(input.text).value === null && extractYesNo(input.text).confidence > 0);
  const valueOk = u.value && !['language', 'pick', 'area', 'name', 'q1', 'q2', 'q3', 'readback', 'correct'].includes(c.state.step)
    && !(/^yes$/i.test(u.value) && heardNo);
  if (result.missed && u.kind === 'ANSWER' && valueOk) {
    const again = respond(c.state, { ...input, text: u.value, understood: u }, ctx);
    if (!again.missed) {
      if (again.candidate) again.candidate = { ...again.candidate, text: input.text, agent: { type: 'understood', value: u.value } };
      result = again;
    }
  }
  return { result, llm: { ms: res.ms, intent: u.kind, topic: null, slots: u.value ? { answer: u.value } : {}, replyIssues: u.issues, spoken: !!u.reply, understood: u } };
}

/**
 * The engine has decided the turn; the model words its line as a person would (reacting to what
 * the caller said). checkSpoken() keeps every fact; a line that fails is spoken as the engine wrote it.
 */
async function speakResult(c, input, result, ctx, speak, onSpeak) {
  if (!input.text?.trim() || input.action || !result.messages?.length) return;
  // Asking again after an answer it could not use: the engine's simpler line is spoken as it is
  // (a reaction to words it did not understand would sound like it did).
  if ((result.state.tries || 0) > (c.state.tries || 0)) return;
  // A language switch or a fixed answer (no fee, "I will ask and call you back") is said as written.
  if (result.messages.some((m) => m.fixed)) return;
  // Before a job is picked the engine's lines are said as written: a reaction there ("Okay, so you
  // said Karate") would repeat words the call has not understood.
  if (!currentJob(result.state, ctx)) return;
  // "Shall we continue with the interview?" is said as written (a rewording turned it into the next question).
  if (result.state.paused) return;
  const sc = buildSpeakContext(c.state, result, ctx, input.text, store.listTurns(c.id));
  if (!sc.next.trim()) return;
  const res = await speak(sc).catch((e) => ({ ok: false, reason: e?.message || 'error', ms: 0 }));
  const issues = res.ok ? checkSpoken(res.reply, sc) : [res.reason];
  if (!issues.length) applySpoken(result, res.reply, res.reply_en, res.ms);
  else {
    // On the record (and the live log): the model's line was not used, and why.
    const last = result.messages[result.messages.length - 1];
    last.agent = { ...(last.agent || {}), spoken: false, speakIssues: issues, speakMs: res.ms };
  }
  onSpeak?.({ ms: res.ms, used: !issues.length, issues, reply: res.reply || null, template: sc.next, step: result.state.step });
}

/**
 * One candidate turn. `translate` (optional) fills the English gloss of free answers when a
 * translation service is configured. With `converse` (CONVERSATION_MODE=llm) one Sarvam chat call
 * per turn drives the conversation and the engine decides. Otherwise the rules run, and `agent`
 * (optional, the Sarvam AI agent) helps only when they could not understand the answer.
 * `onLlm` (optional) receives what the LLM did on this turn.
 */
export async function submitTurn(id, input, { now = Date.now(), translate = null, agent = null, converse = null, understand = null, onLlm = null, speak = null, onSpeak = null } = {}) {
  const c = requireCandidate(id);
  if (c.status !== 'on_call') throw httpError(409, 'This call is not active');
  const ctx = ctxFor(c.job_id, c.agency_id);
  let result;
  let llm = null;
  const who = liveCall(c);
  if (input.text?.trim()) live.emit(liveAgency(c), who, 'heard', { text: String(input.text).slice(0, 300), confidence: input.confidence ?? null }, now);
  else if (input.silence) live.emit(liveAgency(c), who, 'silence', {}, now);
  else if (input.action) live.emit(liveAgency(c), who, 'action', { action: String(input.action) }, now);
  // Before a job is picked, and whenever the call is paused after a question: the model labels the
  // turn (an answer, a job question it answers from the jobs' facts, something it cannot do, yes or
  // no to "shall we continue?"); the engine acts on the label.
  const understandNow = understand && input.text?.trim() && !input.action && !input.silence && (!currentJob(c.state, ctx) || c.state.paused);
  if (understandNow) {
    const out = await respondWithUnderstanding(c, input, ctx, understand);
    result = out.result;
    llm = out.llm;
    onLlm?.(out.llm);
  } else if (converse) {
    const out = await respondWithLlm(c, input, ctx, converse, understand);
    result = out.result;
    llm = out.llm;
    onLlm?.(out.llm);
  } else {
    result = await respondWithAgent(c, input, ctx, agent);
  }
  if (speak) await speakResult(c, input, result, ctx, speak, onSpeak);
  try { emitTurn(c, who, input, result, llm, ctx, now); } catch { /* the log never breaks a call */ }
  if (result.candidate) {
    if (!result.candidate.text_en && translate && c.lang !== 'en') {
      result.candidate.text_en = await translate(result.candidate.text, c.lang).catch(() => null);
      // Keep the translated gloss on stored role answers too.
      for (const k of ['q1', 'q2', 'q3']) {
        const ans = result.state.answers[k];
        if (ans && ans.text?.endsWith(result.candidate.text) && !ans.text_en) ans.text_en = result.candidate.text_en;
      }
    }
    store.insertTurn(id, result.candidate, now);
    // The English copy of the name arrives with the turn: kept only if it spells the same name.
    const nm = result.state.answers?.name;
    if (result.candidate.step === 'name' && nm?.local && result.candidate.text_en) {
      nm.value = latinName(nm.local, extractName(result.candidate.text_en));
    }
  }
  let t = now + 1;
  for (const m of result.messages) store.insertTurn(id, m, t++);
  const patch = { state: result.state };
  if (result.state.flow === 'line') {
    const lineJob = lineJobId(c, result.state);
    if (lineJob !== c.job_id) patch.job_id = lineJob;
    // A name said later in the call ("मेरा नाम हर्षित है") replaces the one heard first.
    if (result.state.answers?.name?.value && (!c.name || c.name === 'Caller' || (result.state.answers.name.changed && c.name !== result.state.answers.name.value))) patch.name = result.state.answers.name.value;
    if (result.state.lang !== c.lang) patch.lang = result.state.lang;
  }
  store.updateCandidate(id, patch);
  if (result.done) finalize(id, result.state, now);
  return { ...sessionView(id), newMessages: result.messages, candidateTurn: result.candidate };
}

/** The Live engine events for one turn: what the model proposed (or why the rules took over), what the rules understood, what the engine decided, and the reply. */
function emitTurn(c, who, input, result, llm, ctx, now) {
  const ag = liveAgency(c);
  if (llm?.fallback) live.emit(ag, who, 'fallback', { reason: String(llm.fallback).slice(0, 120), ms: llm.ms ?? null }, now);
  else if (llm) {
    const slots = Object.fromEntries(Object.entries(llm.slots || {}).map(([k, v]) => [k, !v || typeof v !== 'object' ? v : k === 'area' && v.key ? areaNames(v.key) : v.key ?? v.value ?? v.ok ?? v.has ?? v.text_en ?? v.text ?? null]));
    live.emit(ag, who, 'ai', { intent: llm.intent || null, topic: llm.topic || null, slots, rejected: (llm.rejected || []).map((r) => ({ slot: r?.name || null, reason: r?.reason || null })), reply: llm.spoken ? 'used' : (llm.replyIssues?.length ? 'blocked' : 'template'), replyIssues: (llm.replyIssues || []).slice(0, 3), ms: llm.ms ?? null }, now);
  }
  const cand = result.candidate;
  if (cand?.agent?.type === 'understood' && !llm) live.emit(ag, who, 'agent', { value: cand.agent.value }, now);
  if (input.text?.trim() && !input.action) {
    if (result.missed && !cand?.agent) live.emit(ag, who, 'rule', { understood: false, step: c.state.step }, now);
    else if (cand?.extracted && cand.extracted.value != null) live.emit(ag, who, 'rule', { understood: true, step: c.state.step, value: typeof cand.extracted.value === 'object' ? JSON.stringify(cand.extracted.value) : cand.extracted.value, confidence: cand.extracted.confidence ?? null, by: cand.agent ? 'ai' : 'rules' }, now);
  }
  // The caller's words in English, when the turn has them (shown under the caller's line).
  if (input.text?.trim() && cand?.text_en && cand.text_en !== input.text && !/^(Asked a question|\(silence\))/.test(cand.text_en)) live.emit(ag, who, 'heard_en', { en: String(cand.text_en).slice(0, 300) }, now);
  live.emitAll(ag, who, turnEvents(c.state, result.state, ctx), now);
  if (result.messages?.length) live.emit(ag, who, 'said', saidData(result.messages), now);
}

/** A hiring-line call belongs to the job being discussed; after "I want a different job" with none picked yet, to no job. */
function lineJobId(c, state) {
  if (state.originalJobId) return state.originalJobId;
  return state.declinedJobs?.length ? '' : c.job_id;
}

/** Saves the outcome, scorecard and dashboard summary once the call ends. */
export function finalize(id, state, now = Date.now()) {
  const c = store.getCandidate(id);
  const jobs = allJobs();
  const job = jobs.find((j) => j.id === (c.job_id || state.originalJobId));
  const sc = job ? buildScorecard(state, job, jobs) : { must: [], met: 0, total: 0, answers: [], asked: [], otherQuestions: state.answers?.otherQuestions || [], outcome: state.outcome, endReason: state.endReason, review: state.review, slot: null, rematch: null, readbackConfirmed: false };
  // v3: scores computed by code, the terms read-back and the consent, for the scorecard.
  const target = jobs.find((j) => j.id === (state.rematchJobId || c.job_id || state.originalJobId));
  sc.fit = fitScore(state, target || job);
  sc.intent = intentScore(state, target || job);
  sc.terms = state.answers?.terms || null;
  sc.pool = state.answers?.pool || null;
  sc.travel = state.answers?.travel || null;
  sc.otherRoles = state.answers?.otherRoles || null;
  sc.work = state.answers?.work || null;
  const patch = {
    status: state.outcome,
    slot: state.slot,
    rematch_job_id: state.rematchJobId,
    ended_at: now,
    scorecard: sc,
    summary: job ? summarize(sc, job) : state.endReason === 'human' ? 'Asked for a person before picking a job.' : state.endReason === 'opt_out' ? 'Asked not to be called again.' : state.endReason === 'silence' ? 'The call dropped before they picked a job.' : state.endReason === 'later' ? 'Was busy and asked for a call later.' : state.endReason === 'wrong_number' ? 'Said it was a wrong number.' : 'No open job matched what they want.',
    human_callback: state.human ? 1 : 0,
  };
  if (state.human) patch.note = 'Asked for a person';
  if (state.outcome === 'callback') {
    const retry = new Date(now + 2 * 3600 * 1000);
    patch.retry_at = `${String(retry.getHours()).padStart(2, '0')}:${String(retry.getMinutes()).padStart(2, '0')}`;
    patch.note = state.endReason === 'declined' ? 'Asked to be called later' : 'Line went silent';
  }
  if (state.endReason === 'opt_out') patch.summary = 'Asked not to be called again.';
  if (state.endReason === 'declined' && state.flow === 'invite') patch.summary = 'Not interested in this job. Still open to other jobs.';
  if (state.flow === 'line') {
    const lineJob = lineJobId(c, state);
    if (lineJob !== c.job_id) patch.job_id = lineJob;
  } else if (!c.job_id && state.originalJobId) patch.job_id = state.originalJobId;
  store.updateCandidate(id, patch);
  try { live.emitAll(liveAgency(c), liveCall({ ...c, name: state.answers?.name?.value || c.name }, state), endEvents(sc, state), now); } catch { /* the log never breaks a call */ }
  // The worker profile (one per phone number) and any network-lead request this call answered.
  try {
    net.recordWorker(id, now);
    net.applyLeadResult(id, now);
    live.emit(liveAgency(c), liveCall(c, state), 'profile_saved', { consent: state.answers?.pool?.consent ?? null }, now);
  } catch (e) {
    console.error('Could not update the worker profile:', e.message);
  }
}

/**
 * A call to an agency's hiring line: in the browser (demo), from a job's link page, or a real
 * inbound phone call. The call picks the job unless a job number came with it.
 * The hiring line is the only way in, so no "came from" is stored: every call is `inbound_call`, and
 * the caller is asked once where they heard about the number. (`channel` and `ref` are accepted from
 * older clients and ignored.)
 */
export function startLineCall({ agencyId = 'quickstaff', lang = null, phone = '', name = '', jobId = null }, now = Date.now()) {
  const agency = net.getAgency(agencyId);
  if (!agency) throw httpError(404, 'Agency not found');
  const known = phone ? net.workerByPhone(phone) : null;
  const preset = jobId ? findJob(jobId) : null;
  const presetOk = preset && preset.status === 'open' && (preset.agency_id || 'quickstaff') === agencyId ? preset : null;
  // Every hiring-line call starts in Hindi (the caller can switch at any time), unless the screen
  // that started it picked a language.
  const hint = ['hi', 'mr', 'en'].includes(lang) ? lang : 'hi';
  const callerName = String(name || known?.name || '').trim().slice(0, 60);
  const id = randomUUID().slice(0, 8);
  store.insertCandidate({
    id, name: callerName || 'Caller', phone: String(phone || '').replace(/\D/g, '').slice(-10), lang: hint,
    job_id: presetOk?.id || '', status: 'calling', applied_at: now,
    state: createState({ job: null, lang: hint, name: callerName, flow: 'line', presetJobId: presetOk?.id || null, askHeard: true }),
    agency_id: agencyId, channel: 'inbound_call', referred_by: null, worker_id: known?.id || null,
  });
  return id;
}

/** Candidate changes their interview slot on the outcome screen. */
export function chooseSlot(id, index) {
  const c = requireCandidate(id);
  const job = findJob(c.rematch_job_id || c.job_id);
  const slot = job.slots[index];
  if (!slot || !['fit', 'rematched', 'review'].includes(c.status)) throw httpError(400, 'Cannot change the slot');
  const state = { ...c.state, slot };
  const scorecard = c.scorecard ? { ...c.scorecard, slot } : c.scorecard;
  store.updateCandidate(id, { slot, state, scorecard });
  return sessionView(id);
}

/** Not-fit candidate taps "Accept" on another open job. */
export function acceptOffer(id, jobId) {
  const c = requireCandidate(id);
  if (c.status !== 'not_fit') throw httpError(400, 'Nothing to accept');
  const offers = findOffers(c.state, ctxFor(c.job_id, c.agency_id));
  if (!offers.includes(jobId)) throw httpError(400, 'That job is not available');
  const alt = findJob(jobId);
  const state = { ...c.state, rematchJobId: jobId, jobId, slot: alt.slots[0], outcome: 'rematched' };
  const jobs = allJobs();
  const sc = buildScorecard(state, findJob(c.job_id), jobs);
  store.updateCandidate(id, { status: 'rematched', rematch_job_id: jobId, slot: alt.slots[0], state, scorecard: sc, summary: summarize(sc, findJob(c.job_id)) });
  return sessionView(id);
}

/** Recruiter actions on the scorecard. */
export function recruiterDecision(id, { action, reason }) {
  const c = requireCandidate(id);
  if (action === 'confirm') store.updateCandidate(id, { decision: 'confirmed', decision_reason: null });
  else if (action === 'call') store.updateCandidate(id, { decision: 'calling_myself', decision_reason: null });
  else if (action === 'not_fit') {
    const why = String(reason || '').trim();
    if (why.length < 3) throw httpError(400, 'A reason is needed');
    store.updateCandidate(id, { decision: 'not_fit', decision_reason: why.slice(0, 300) });
  } else if (action === 'undo') store.updateCandidate(id, { decision: null, decision_reason: null });
  else throw httpError(400, 'Unknown action');
  return candidateDetail(c.id);
}

// ------------------------------------------------------------------ views

const STEP_EXPECTS_YESNO = new Set(['consent', 'shift', 'aadhaar', 'readback', 'offer', 'slot', 'other_roles', 'terms', 'pool']);

/** What the candidate's phone screens need. */
export function sessionView(id) {
  const c = requireCandidate(id);
  const lang = c.lang;
  const job = findJob(c.job_id);
  const target = findJob(c.rematch_job_id || c.job_id);
  const home = c.state?.answers?.area?.key || null;
  const turns = store.listTurns(id);
  const lastBot = [...turns].reverse().find((t) => t.speaker === 'bot');
  const state = c.state || {};
  let offers = [];
  if (c.status === 'not_fit') offers = findOffers(state, ctxFor(c.job_id, c.agency_id)).map((jid) => jobSummary(findJob(jid), lang, home));
  const failedKey = state.failed?.[0] || null;
  const agency = net.getAgency(c.agency_id || job?.agency_id || 'quickstaff');
  const worker = c.worker_id ? net.getWorker(c.worker_id) : null;
  return {
    id: c.id,
    name: c.name,
    firstName: c.name.split(' ')[0],
    lang,
    status: c.status,
    step: state.step,
    progress: progressOf(state),
    progressSteps: PROGRESS_STEPS,
    expect: state.mode === 'yesno' || STEP_EXPECTS_YESNO.has(state.step) || (state.step === 'pick' && state.picks?.length === 1) ? 'yesno' : 'free',
    done: !!state.done || ['callback', 'fit', 'review', 'rematched', 'not_fit'].includes(c.status),
    agency: agency?.name || AGENCY.name,
    job: jobSummary(job, lang, home),
    target: jobSummary(target, lang, home),
    slot: c.slot,
    slotLabel: slotText(c.slot, lang),
    slots: (target?.slots || []).map((s) => ({ value: s, label: slotText(s, lang), short: slotShort(s) })),
    failed: failedKey,
    offers,
    retryAt: c.retry_at,
    humanCallback: c.human_callback,
    lastBot: lastBot ? { text: lastBot.text, text_en: lastBot.text_en, kind: lastBot.kind, step: lastBot.step } : null,
    turns: turns.map((t) => ({ id: t.id, speaker: t.speaker, text: t.text, text_en: t.text_en, kind: t.kind, step: t.step, confidence: t.confidence, agent: t.agent || null })),
    startedAt: c.called_at,
    demo: state.demo || null, // this call runs in Demo mode (browser speech, rules)
    flow: state.flow || 'job',
    picks: state.step === 'pick' ? (state.picks || []).map((jid) => jobSummary(findJob(jid), lang, home)) : [],
    terms: state.answers?.terms || null,
    pool: state.answers?.pool || null,
    referral: worker ? { code: worker.referral_code, bonus: target?.referral_bonus || 0 } : null,
    hiringNumber: agency?.hiring_number || null,
    agencySlug: agency?.slug || null,
  };
}

function statusLabel(c) {
  switch (c.status) {
    case 'fit': return c.slot ? `Fit · ${slotShort(c.slot)}` : 'Fit';
    case 'review': return 'Needs review';
    case 'rematched': return `Rematched · ${c.scorecard?.rematch?.area || ''}`.trim();
    case 'not_fit': return 'Not fit';
    case 'callback': return c.retry_at ? `Retry at ${c.retry_at}` : 'Call back';
    case 'on_call': return 'On call now';
    case 'calling': return 'Calling…';
    default: return c.status;
  }
}

/**
 * One candidate row for a job dashboard. `viewJobId` is the job being looked at, so a person who
 * was rematched shows "Rematched to X" on the job they applied for and "From Y" on the new job.
 */
export function candidateRow(c, jobsById, viewJobId = null) {
  const job = jobsById[c.job_id];
  const sc = c.scorecard;
  const label = (j) => (j ? `${roleName(j.role_key, reqLang())} · ${areaName(j.area_key, reqLang())}` : '');
  const cameFromOtherJob = viewJobId && c.rematch_job_id === viewJobId && c.job_id !== viewJobId;
  return {
    id: c.id,
    name: c.name,
    initials: c.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase(),
    phone: c.phone,
    note: cameFromOtherJob ? tx('Rematched from {job}', { job: label(job) }) : txStored(c.note) || (c.status === 'calling' ? tx('Calling now') : ''),
    job: label(job) || c.job_id,
    jobId: c.job_id,
    rematchJobId: c.rematch_job_id,
    lang: c.lang,
    language: langName(c.lang) || undefined,
    status: c.status,
    statusLabel: statusLabel(c),
    summary: c.summary || '',
    met: sc?.total ? sc.met : null,
    total: sc?.total || null,
    decision: c.decision,
    appliedAt: c.applied_at,
    calledAt: c.called_at,
  };
}

export function candidateDetail(id) {
  const c = requireCandidate(id);
  const jobs = allJobs();
  const jobsById = Object.fromEntries(jobs.map((j) => [j.id, j]));
  const job = jobsById[c.job_id];
  const turns = store.listTurns(id);
  const duration = c.called_at && c.ended_at ? Math.max(0, Math.round((c.ended_at - c.called_at) / 1000)) : null;
  return {
    ...candidateRow(c, jobsById),
    phone: c.phone,
    jobDetail: jobSummary(job, reqLang(), c.state?.answers?.area?.key),
    scorecard: c.scorecard,
    slot: c.slot,
    slotLabel: slotText(c.slot, reqLang()),
    decisionReason: c.decision_reason,
    humanCallback: c.human_callback,
    retryAt: c.retry_at,
    duration,
    turns: turns.map((t) => ({ id: t.id, speaker: t.speaker, text: t.text, text_en: t.text_en, kind: t.kind, step: t.step, confidence: t.confidence, agent: t.agent || null, offset: c.called_at ? Math.round((t.ts - c.called_at) / 1000) : 0 })),
  };
}

function statsFor(cands, jobId) {
  const called = cands.filter((c) => c.called_at);
  const waits = called.map((c) => (c.called_at - c.applied_at) / 60000).sort((a, b) => a - b);
  const median = waits.length ? waits[Math.floor((waits.length - 1) / 2)] : null;
  const count = (s) => cands.filter((c) => c.status === s).length;
  return {
    stats: {
      applied: cands.length,
      calledBack: called.length,
      medianWaitMin: median === null ? null : Math.max(1, Math.round(median)),
      // Interviews booked for THIS job (people rematched elsewhere count for their new job).
      booked: cands.filter((c) => c.slot && ['fit', 'rematched', 'review'].includes(c.status) && (c.rematch_job_id || c.job_id) === jobId).length,
      review: count('review'),
    },
    counts: {
      all: cands.length, fit: count('fit'), review: count('review'), rematched: count('rematched'),
      callback: cands.filter((c) => ['callback', 'calling', 'on_call'].includes(c.status)).length, not_fit: count('not_fit'),
    },
  };
}

/** Admin "Jobs" list: every job with its numbers, for the Open and Closed tabs. */
export function jobsOverview() {
  const cands = store.listCandidates();
  return allJobs().map((j) => {
    const mine = cands.filter((c) => c.job_id === j.id || c.rematch_job_id === j.id);
    const last = mine.reduce((m, c) => Math.max(m, c.applied_at), 0);
    return {
      ...jobSummary(j, reqLang()),
      status: j.status,
      slots: j.slots.map(slotShort),
      questions: j.questions.map((q) => q.en),
      mustHaves: j.must_haves,
      roleKey: j.role_key,
      areaKey: j.area_key,
      applicants: mine.length,
      booked: mine.filter((c) => c.slot && ['fit', 'rematched', 'review'].includes(c.status) && (c.rematch_job_id || c.job_id) === j.id).length,
      needsReview: mine.filter((c) => c.status === 'review').length,
      lastApplicationAt: last || null,
      createdAt: j.created_at,
      closedAt: j.closed_at || null,
    };
  });
}

/** One job's dashboard: the job, its numbers and every candidate with contact details. */
export function jobDashboard(jobId) {
  const job = findJob(jobId);
  if (!job) throw httpError(404, 'Job not found');
  const jobs = allJobs();
  const jobsById = Object.fromEntries(jobs.map((j) => [j.id, j]));
  const cands = store.listCandidatesForJob(jobId);
  return {
    job: jobsOverview().find((j) => j.id === jobId),
    ...statsFor(cands, jobId),
    candidates: cands.map((c) => candidateRow(c, jobsById, jobId)),
  };
}

// ------------------------------------------------------------------ CSV export

const CSV_STATUS = { fit: 'Fit', review: 'Needs review', rematched: 'Rematched', not_fit: 'Not fit', callback: 'Call back', calling: 'Calling', on_call: 'On call' };
const iso = (ms) => (ms ? new Date(ms).toISOString().replace('T', ' ').slice(0, 16) : '');

/** One CSV cell. Quotes when needed, and neutralises formula injection (=, +, -, @ at the start). */
function cell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Every candidate of one job with everything Kaamyab captured, as CSV.
 * Starts with a UTF-8 BOM so Excel shows Hindi and Marathi text correctly.
 */
export function jobCandidatesCsv(jobId, status = null) {
  const job = findJob(jobId);
  if (!job) throw httpError(404, 'Job not found');
  const jobs = allJobs();
  const jobsById = Object.fromEntries(jobs.map((j) => [j.id, j]));
  let cands = store.listCandidatesForJob(jobId);
  if (status === 'callback') cands = cands.filter((c) => ['callback', 'calling', 'on_call'].includes(c.status));
  else if (status && status !== 'all') cands = cands.filter((c) => c.status === status);

  const label = (j) => (j ? `${roleName(j.role_key, 'en')} - ${areaName(j.area_key, 'en')}` : '');
  const header = [
    'Candidate ID', 'Name', 'Mobile', 'Language', 'Job applied for', 'Now considered for', 'Status', 'Interview slot',
    'Must-haves met', 'Must-haves checked', 'Lives in', 'Distance (km)', 'Shift OK', 'Aadhaar', 'Age',
    'Question 1', 'Answer 1 (English)', 'Answer 1 (original)', 'Question 2', 'Answer 2 (English)', 'Answer 2 (original)',
    'Expected pay (Rs/month)', 'Can join', 'Asked about', 'Needs review because', 'Wants a person to call',
    'Recruiter decision', 'Decision reason', 'Summary', 'Applied at (UTC)', 'Called at (UTC)', 'Wait before call (min)', 'Call duration (s)',
  ];
  const yn = (v) => (v === true ? 'Yes' : v === false ? 'No' : '');
  const rows = cands.map((c) => {
    const sc = c.scorecard || {};
    const must = Object.fromEntries((sc.must || []).map((m) => [m.key, m]));
    const ans = sc.answers || [];
    const a = c.state?.answers || {};
    return [
      c.id, c.name, c.phone, { hi: 'Hindi', mr: 'Marathi', en: 'English' }[c.lang], label(jobsById[c.job_id]),
      label(jobsById[c.rematch_job_id || c.job_id]), CSV_STATUS[c.status] || c.status, c.slot ? slotText(c.slot, 'en') : '',
      // Two plain numbers: "3/4" in one cell is read by Excel as a date (3 April).
      sc.total ? sc.met : '', sc.total || '', a.area?.key ? areaName(a.area.key, 'en') : must.distance?.value || '',
      must.distance?.detail?.startsWith('About') ? must.distance.detail.replace(/\D/g, '') : '', yn(must.shift?.pass), yn(must.aadhaar?.pass),
      a.age?.value || (must.age?.pass === true ? '18+' : must.age?.pass === false ? 'Under 18' : ''),
      ans[0]?.label || '', ans[0]?.text_en || '', ans[0]?.text || '', ans[1]?.label || '', ans[1]?.text_en || '', ans[1]?.text || '',
      sc.pay || '', sc.join || '', (sc.asked || []).join('; '), (sc.review || []).join('; '), c.human_callback ? 'Yes' : '',
      { confirmed: 'Interview confirmed', calling_myself: 'Recruiter calling', not_fit: 'Marked not fit' }[c.decision] || '', c.decision_reason || '',
      c.summary || '', iso(c.applied_at), iso(c.called_at),
      c.called_at ? Math.round((c.called_at - c.applied_at) / 60000) : '',
      c.called_at && c.ended_at ? Math.round((c.ended_at - c.called_at) / 1000) : '',
    ];
  });
  return '﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
