// Confirm calls: the agency (or a shop owner) ticks workers on a job's Applications page and
// Kaamyab calls each one to check they applied and are still free to start.
//
// Phone (Sarvam Voice Agents): the call goes out from the one registered agent number through the
// same relay agent as the hiring line (docs/sarvam-confirm-calls.md). Its tools call
// /api/voice/sarvam/start and /turn with our call id (cf-...); those are routed here, so the
// engine in engine/confirm.js decides every word and the outcome. When the call ends Sarvam posts to
// /api/webhooks/sarvam-confirm/:id.
//
// Browser (no phone set up, or the number is not in OUTBOUND_ALLOW): the same call runs on the
// agency screen, with the recruiter answering as the worker. Same engine, same result.
//
// The result updates three places in one transaction:
//   confirm_calls          the call itself (status, answers, transcript)
//   candidates.availability  shown on the job's Applications page
//   workers                last check-in, join day, and status `not_looking` if they asked not to be called

import { randomUUID } from 'node:crypto';
import * as store from './db.js';
import * as net from './network.js';
import { findJob, jobSummary } from './service.js';
import { createConfirm, resultOf, respond, start } from './engine/confirm.js';
import { jobVars, shiftText } from './engine/i18n.js';
import * as live from './live.js';
import { jobBrief } from './engine/trace.js';

/** Who a confirm or lead call is, for the Live engine log (the phone is masked there). */
function liveWho(call) {
  const c = store.getCandidate(call.candidate_id);
  return { id: call.id, kind: call.state?.kind === 'lead' ? 'lead' : 'confirm', name: c?.name && c.name !== 'Caller' ? c.name : '', phone: call.phone };
}
/** The answers the confirm engine took this turn (looking, applied, available, interest, join, later). */
function liveAnswers(call, prev, next, now) {
  for (const [key, a] of Object.entries(next?.answers || {})) {
    if (!a || a.value === undefined || a.value === null || JSON.stringify(prev?.answers?.[key]) === JSON.stringify(a)) continue;
    live.emit(call.agency_id, liveWho(call), 'lead_answer', { key, value: a.value }, now);
  }
}

const { db } = store;
const httpError = (status, message) => Object.assign(new Error(message), { status });
const LANG_NAME = { hi: 'Hindi', mr: 'Marathi', en: 'English' };
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const OPEN = new Set(['queued', 'dialing', 'on_call']);
export const isConfirmId = (id) => typeof id === 'string' && id.startsWith('cf-');

const COLS = ['agency_id', 'job_id', 'candidate_id', 'worker_id', 'phone', 'lang', 'status', 'mode', 'state', 'result', 'transcript', 'attempt_id', 'interaction_id', 'tries', 'duration', 'note', 'updated_at'];
const JSON_COLS = new Set(['state', 'result', 'transcript']);
const rowToCall = (r) => (r ? { ...r, state: parse(r.state), result: parse(r.result), transcript: parse(r.transcript) || [] } : null);
export const getCall = (id) => rowToCall(db.prepare('SELECT * FROM confirm_calls WHERE id = ?').get(id));
function update(id, patch, now = Date.now()) {
  const p = { ...patch, updated_at: now };
  const keys = Object.keys(p).filter((k) => COLS.includes(k));
  db.prepare(`UPDATE confirm_calls SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
    .run(...keys.map((k) => (JSON_COLS.has(k) ? JSON.stringify(p[k]) : p[k] ?? null)), id);
  return getCall(id);
}

/** The engine's opening state: a confirm call for an application, or a lead availability call. */
function stateFor(c, job) {
  const agency = net.getAgency(job.agency_id || 'quickstaff');
  const s = jobSummary(job, c.lang || 'hi');
  const lead = !!c.lead_request_id;
  const pay = lead ? jobVars(job, c.lang || 'hi', agency).payText : '';
  const payEn = lead ? jobVars(job, 'en', agency).payText : '';
  const lang = c.lang || 'hi';
  return createConfirm({ kind: lead ? 'lead' : 'confirm', lang, name: (c.name || '').split(' ')[0], agency: agency?.name || 'Kaamyab', role: s.role, area: s.area, roleEn: s.roleEn, areaEn: s.areaEn, pay, payEn,
    terms: lead ? leadTerms(job, lang) : '', termsEn: lead ? leadTerms(job, 'en') : '' });
}

// When a shop needs the worker: read to the worker exactly as the shop chose it.
const NEEDED_SAY = {
  today: { en: 'Needed from today', hi: 'आज से चाहिए', mr: 'आजपासून हवे' },
  thisweek: { en: 'Needed this week', hi: 'इसी हफ़्ते चाहिए', mr: 'याच आठवड्यात हवे' },
  nextweek: { en: 'Needed next week', hi: 'अगले हफ़्ते चाहिए', mr: 'पुढच्या आठवड्यात हवे' },
};
/** ", day shift, 9 am to 6 pm. Needed from today": the timing and start the lead call reads after the pay. */
export function leadTerms(job, lang) {
  const stop = lang === 'hi' ? '।' : '.';
  const needed = NEEDED_SAY[job.needed]?.[lang];
  return `, ${shiftText(job, lang)}${needed ? `${stop} ${needed}` : ''}`;
}

/**
 * A lead availability call for one Kaamyab-leads request (the agency asked us to check the worker).
 * Reuses the call still waiting, if any. `canPhone(phone)` as in createCalls.
 */
export function createLeadCall(agencyId, leadRequestId, { canPhone = () => false, now = Date.now() } = {}) {
  const lr = net.getLeadRequest(leadRequestId);
  if (!lr || lr.agency_id !== agencyId) throw httpError(404, 'Lead not found');
  const c = store.getCandidate(lr.candidate_id);
  if (!c?.phone) throw httpError(409, 'No phone number for this worker');
  const last = db.prepare('SELECT id FROM confirm_calls WHERE candidate_id = ? ORDER BY created_at DESC LIMIT 1').get(c.id);
  if (last) {
    const call = getCall(last.id);
    if (call.status === 'queued' || call.status === 'dialing') return update(call.id, { mode: canPhone(c.phone) ? 'phone' : 'browser' }, now);
    if (OPEN.has(call.status)) return call;
    if (lr.status === 'calling') return requeue(agencyId, call.id, now, canPhone(c.phone) ? 'phone' : 'browser');
    return call;
  }
  const id = `cf-${randomUUID().slice(0, 8)}`;
  const mode = canPhone(c.phone) ? 'phone' : 'browser';
  db.prepare(`INSERT INTO confirm_calls (id, agency_id, job_id, candidate_id, worker_id, phone, lang, status, mode, state, tries, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, 0, ?, ?)`)
    .run(id, agencyId, lr.job_id, c.id, lr.worker_id, c.phone, c.lang || 'hi', mode, JSON.stringify(stateFor(c, findJob(lr.job_id))), now, now);
  // A call started the old way (the full interview) starts over as the short availability call.
  store.updateCandidate(c.id, { status: 'calling', availability: { status: 'calling', at: now, callId: id } });
  return getCall(id);
}

/** The latest availability call for a lead request (null if none yet). */
export function callForLead(leadRequest) {
  const r = leadRequest?.candidate_id && db.prepare('SELECT id FROM confirm_calls WHERE candidate_id = ? ORDER BY created_at DESC LIMIT 1').get(leadRequest.candidate_id);
  return r ? getCall(r.id) : null;
}

/**
 * The agency ticked these applications: one confirm call each. Skips workers already placed in a job,
 * applications with no phone number, and ones with a confirm call still in progress.
 * `canPhone(phone)` says whether a real call may go to that number (phone line set up and the
 * number in OUTBOUND_ALLOW); otherwise the call runs in the browser.
 * @returns {{ created: object[], skipped: { candidateId, reason }[] }}
 */
export function createCalls(agencyId, jobId, candidateIds, { canPhone = () => false, now = Date.now() } = {}) {
  const job = findJob(jobId);
  if (!job || (job.agency_id || 'quickstaff') !== agencyId) throw httpError(404, 'Job not found');
  const created = [];
  const skipped = [];
  for (const cid of [...new Set(candidateIds || [])].slice(0, 50)) {
    const c = store.getCandidate(cid);
    if (!c || ((c.rematch_job_id || c.job_id) !== jobId)) { skipped.push({ candidateId: cid, reason: 'not_this_job' }); continue; }
    if (!c.phone) { skipped.push({ candidateId: cid, reason: 'no_phone' }); continue; }
    const w = c.worker_id ? net.getWorker(c.worker_id) : net.workerByPhone(c.phone);
    if (w?.status === 'placed') { skipped.push({ candidateId: cid, reason: 'placed' }); continue; }
    const open = db.prepare(`SELECT id FROM confirm_calls WHERE candidate_id = ? AND status IN ('queued','dialing','on_call')`).get(cid);
    if (open) { skipped.push({ candidateId: cid, reason: 'in_progress' }); continue; }
    const id = `cf-${randomUUID().slice(0, 8)}`;
    // Real calls only to numbers allowed by OUTBOUND_ALLOW; every other call runs in the browser.
    const mode = canPhone(c.phone) ? 'phone' : 'browser';
    db.prepare(`INSERT INTO confirm_calls (id, agency_id, job_id, candidate_id, worker_id, phone, lang, status, mode, state, tries, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, 0, ?, ?)`)
      .run(id, agencyId, jobId, cid, w?.id || null, c.phone, c.lang || 'hi', mode, JSON.stringify(stateFor(c, job)), now, now);
    store.updateCandidate(cid, { availability: { status: 'calling', at: now, callId: id } });
    created.push(getCall(id));
  }
  return { created, skipped };
}

/** Ring the worker through Sarvam (the call must be queued and in phone mode). */
export async function dial(id, placeCall, { publicUrl, webhookToken, now = Date.now() } = {}) {
  const call = getCall(id);
  if (!call) throw httpError(404, 'Call not found');
  if (call.mode !== 'phone') throw httpError(409, 'This call runs in the browser');
  if (!['queued', 'no_answer', 'failed'].includes(call.status)) throw httpError(409, 'This call is already under way');
  const attemptId = await placeCall({
    id, phone: call.phone,
    variables: { call_id: id, language: LANG_NAME[call.lang] || 'Hindi', first_message: '' },
    webhookUrl: `${publicUrl}/api/webhooks/sarvam-confirm/${id}?token=${webhookToken(id)}`,
  });
  return update(id, { status: 'dialing', attempt_id: attemptId, tries: (call.tries || 0) + 1, note: 'Ringing from the hiring line' }, now);
}

/** The call connected (Sarvam's on_start tool, or the browser opened it): greet and ask the first question. */
export function startCall(id, { interactionId = null, now = Date.now() } = {}) {
  const call = getCall(id);
  if (!call) throw httpError(404, 'Call not found');
  if (call.status === 'on_call' && call.state?.done === false && call.transcript.length) {
    return { call, say: call.transcript.filter((t) => t.who === 'agent').slice(-1)[0]?.text || '', done: false };
  }
  if (!OPEN.has(call.status) && !['no_answer', 'failed'].includes(call.status)) throw httpError(409, 'This call has ended');
  const job = findJob(call.job_id);
  const c = store.getCandidate(call.candidate_id);
  const { state, messages } = start(stateFor(c, job));
  const transcript = messages.map((m) => ({ who: 'agent', text: m.text, en: m.text_en, at: now }));
  const tries = call.mode === 'browser' ? (call.tries || 0) + 1 : call.tries;
  const next = update(id, { status: 'on_call', state, transcript, tries, interaction_id: interactionId || call.interaction_id }, now);
  try {
    const who = liveWho(next);
    live.emit(call.agency_id, who, 'call_start', { channel: state.kind === 'lead' ? 'lead_call' : 'confirm_call', mode: call.mode, lang: state.lang, job: jobBrief(job) }, now);
    live.emit(call.agency_id, who, 'said', { lines: messages.map((m) => ({ text: m.text, en: m.text_en || null })) }, now);
  } catch { /* the log never breaks a call */ }
  return { call: next, say: messages.map((m) => m.text).join(' '), done: false };
}

/** The worker said something; returns what to say next. */
export function turn(id, input, now = Date.now()) {
  const call = getCall(id);
  if (!call) throw httpError(404, 'Call not found');
  if (call.status !== 'on_call') return { call, say: '', done: true };
  const said = String(input?.text ?? input?.said ?? '').trim().slice(0, 500);
  const { state, messages } = respond(call.state, input?.action ? input : said ? { text: said, confidence: input?.confidence ?? 0.85 } : { silence: true });
  const transcript = [...call.transcript, ...(said ? [{ who: 'worker', text: said, at: now }] : []), ...messages.map((m) => ({ who: 'agent', text: m.text, en: m.text_en, at: now }))];
  let next = update(id, { state, transcript }, now);
  try {
    const who = liveWho(next);
    if (said) live.emit(call.agency_id, who, 'heard', { text: said.slice(0, 300), confidence: input?.confidence ?? null }, now);
    else if (!input?.action) live.emit(call.agency_id, who, 'silence', {}, now);
    liveAnswers(next, call.state, state, now);
    if (messages.length) live.emit(call.agency_id, who, 'said', { lines: messages.map((m) => ({ text: m.text, en: m.text_en || null })) }, now);
  } catch { /* the log never breaks a call */ }
  if (state.done) next = finishCall(id, now);
  return { call: next, say: messages.map((m) => m.text).join(' '), done: state.done };
}

/**
 * Writes the outcome to the call, the application and the worker, in one transaction.
 * Called when the engine ends the call, or when the line drops (the engine's answers so far decide).
 */
export function finishCall(id, now = Date.now()) {
  const call = getCall(id);
  const state = call.state?.done ? call.state : { ...call.state, done: true, outcome: call.state?.outcome || 'unclear' };
  const r = resultOf(state);
  const status = r.outcome; // confirmed | not_available | not_applied | human | unclear
  db.exec('BEGIN');
  try {
    update(id, { status, state, result: r }, now);
    const c = store.getCandidate(call.candidate_id);
    store.updateCandidate(call.candidate_id, {
      availability: { status, join: r.join, keepCalling: r.keepCalling, at: now, callId: id },
      ...(status === 'human' ? { human_callback: 1 } : {}),
    });
    const w = call.worker_id ? net.getWorker(call.worker_id) : c?.phone ? net.workerByPhone(c.phone) : null;
    if (c?.lead_request_id) {
      net.applyLeadAvailability(c.lead_request_id, status, { join: r.join, now });
      // The scorecard shows this call: its lines become the candidate's transcript (once).
      if (!store.listTurns(c.id).length) {
        for (const [i, l] of (getCall(id).transcript || []).entries()) {
          store.insertTurn(c.id, { speaker: l.who === 'worker' ? 'candidate' : 'bot', step: 'availability', text: l.text, text_en: l.en || null, kind: 'normal' }, (l.at || now) + i);
        }
      }
    }
    else if (w && w.status !== 'placed') {
      const patch = {};
      if (status === 'confirmed') Object.assign(patch, { last_active_at: now, status: 'available', ...(r.join ? { join_key: r.join } : {}) });
      if (status === 'not_available') Object.assign(patch, r.keepCalling === false ? { status: 'not_looking', consent: false } : { last_active_at: now });
      if (Object.keys(patch).length) net.updateWorker(w.id, patch);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  try {
    const lead = state.kind === 'lead';
    live.emit(call.agency_id, liveWho(call), 'lead_result', { outcome: status, join: r.join || null, lead, unlocked: lead && status === 'confirmed', fee: lead && status === 'confirmed' ? 499 : 0 }, now);
  } catch { /* the log never breaks a call */ }
  return getCall(id);
}

/**
 * Sarvam's end-of-call webhook for a confirm call. A call that never connected becomes no_answer;
 * one that dropped mid-way is finished with the answers it got.
 * @param payload { status?, duration?, interaction_id?, interaction_transcript? }
 */
export function endFromWebhook(id, payload = {}, now = Date.now()) {
  const call = getCall(id);
  if (!call) throw httpError(404, 'Call not found');
  const duration = Math.max(0, Number(payload.duration) || 0);
  const lines = (Array.isArray(payload.interaction_transcript) ? payload.interaction_transcript : []).slice(0, 200)
    .map((l) => ({ who: l.role === 'user' ? 'worker' : 'agent', text: String(l.indic_text || l.text || l.en_text || '').slice(0, 600), en: String(l.en_text || '').slice(0, 600) }));
  const patch = { duration, interaction_id: payload.interaction_id || call.interaction_id, ...(lines.length ? { transcript: lines } : {}) };
  const connected = call.status === 'on_call' || (payload.status && String(payload.status) === 'connected');
  if (!connected && OPEN.has(call.status)) {
    const label = { no_answer: 'No answer', busy: 'Line busy' }[payload.status] || 'Could not connect';
    update(id, { ...patch, status: 'no_answer', note: label }, now);
    store.updateCandidate(call.candidate_id, { availability: { status: 'no_answer', at: now, callId: id } });
    const lc = store.getCandidate(call.candidate_id);
    if (lc?.lead_request_id) net.applyLeadAvailability(lc.lead_request_id, 'no_answer', { now });
  } else {
    update(id, patch, now);
    if (getCall(id).status === 'on_call') finishCall(id, now);
  }
  net.logBilling(call.agency_id, 'confirm_minutes', id, Math.ceil(duration / 60), now);
  return getCall(id);
}

/** A call that stayed "dialing" for 10 minutes with no webhook: treat it as not answered. */
export function expireStale(now = Date.now()) {
  const stale = db.prepare("SELECT id, candidate_id FROM confirm_calls WHERE status = 'dialing' AND updated_at < ?").all(now - 10 * 60000);
  for (const r of stale) {
    update(r.id, { status: 'no_answer', note: 'No result from the phone line' }, now);
    store.updateCandidate(r.candidate_id, { availability: { status: 'no_answer', at: now, callId: r.id } });
    const lc = store.getCandidate(r.candidate_id);
    if (lc?.lead_request_id) net.applyLeadAvailability(lc.lead_request_id, 'no_answer', { now });
  }
  return stale.length;
}

/** Call again: a fresh attempt on the same row (keeps the try count). */
export function requeue(agencyId, id, now = Date.now(), mode = null) {
  const call = getCall(id);
  if (!call || call.agency_id !== agencyId) throw httpError(404, 'Call not found');
  if (OPEN.has(call.status)) throw httpError(409, 'This call is still under way');
  const c = store.getCandidate(call.candidate_id);
  const next = update(id, { status: 'queued', state: stateFor(c, findJob(call.job_id)), result: null, transcript: [], note: null, ...(mode ? { mode } : {}) }, now);
  store.updateCandidate(call.candidate_id, { availability: { status: 'calling', at: now, callId: id } });
  return next;
}

/** The job's confirm calls, newest first, for the Applications page. */
export function listForJob(agencyId, jobId) {
  const job = findJob(jobId);
  if (!job || (job.agency_id || 'quickstaff') !== agencyId) throw httpError(404, 'Job not found');
  return db.prepare('SELECT * FROM confirm_calls WHERE job_id = ? ORDER BY created_at DESC').all(jobId).map(rowToCall).map((x) => {
    const c = store.getCandidate(x.candidate_id);
    return { id: x.id, candidateId: x.candidate_id, name: c?.name || '', status: x.status, mode: x.mode, tries: x.tries, note: x.note, result: x.result, transcript: x.transcript, at: x.updated_at };
  });
}

/** Admin check that a call belongs to this agency. */
export function callFor(agencyId, id) {
  const call = getCall(id);
  if (!call || call.agency_id !== agencyId) throw httpError(404, 'Call not found');
  return call;
}

/** The phone call could not be placed: the call waits in the browser instead. */
export function fallBackToBrowser(id, reason, now = Date.now()) {
  return update(id, { mode: 'browser', status: 'queued', note: `Phone call not placed: ${String(reason || '').slice(0, 160)}` }, now);
}
