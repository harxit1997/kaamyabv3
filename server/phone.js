// Real phone interviews through Sarvam Voice Agents.
//
// 1. startPhoneCall(): the worker taps "Call my phone". We ask Sarvam to ring their number, passing
//    the job and the questions as agent variables.
// 2. applyPhoneResult(): when the call ends Sarvam posts the transcript and the variables its agent
//    filled in. We replay those answers through the SAME interview engine the in-app call uses, so
//    must-haves, read-back logic, scorecard and fit / not-fit come from one set of rules.

import * as store from './db.js';
import { ctxFor, finalize, findJob, jobSummary } from './service.js';
import { missingAnswer, respond, start } from './engine/interview.js';
import { slotText } from './engine/i18n.js';

const LANG_NAME = { hi: 'Hindi', mr: 'Marathi', en: 'English' };
const httpError = (status, message) => Object.assign(new Error(message), { status });

/** The variables handed to the Sarvam agent at the start of the call (all strings). */
export function callVariables(c) {
  const job = findJob(c.job_id);
  const s = jobSummary(job, c.lang);
  const q = (i) => (job.questions?.[i] ? job.questions[i][c.lang] || job.questions[i].en : '');
  return {
    candidate_name: c.name.split(' ')[0],
    language: LANG_NAME[c.lang],
    agency: 'QuickStaff',
    job_role: s.role,
    job_area: s.area,
    job_address: s.address,
    shift: s.shift,
    shift_type: job.shift_type,
    pay: `${job.pay} rupees a month${job.pf ? ' + PF' : ''}`,
    pf: job.pf ? 'yes' : 'no',
    work_days: s.offDays ? `${s.daysPerWeek} days a week, off: ${s.offDays}` : 'all 7 days',
    perks: (s.perks || []).join(', '),
    interview_slots: (job.slots || []).map((sl) => slotText(sl, c.lang)).join(' ; '),
    role_question_1: q(0),
    role_question_2: q(1),
    role_question_3: q(2),
    checks: ['distance', 'shift', 'aadhaar', 'age'].filter((m) => job.must_haves?.[m] !== false).join(', '),
  };
}

export async function startPhoneCall(id, placeCall, now = Date.now()) {
  const c = store.getCandidate(id);
  if (!c) throw httpError(404, 'Application not found');
  if (c.status !== 'calling') throw httpError(409, 'This interview has already started');
  if (c.phone_call?.status === 'dialing' && now - c.phone_call.at < 120000) return c.phone_call;
  const attemptId = await placeCall({ id, phone: c.phone, variables: callVariables(c) });
  const phoneCall = { attempt_id: attemptId, status: 'dialing', at: now };
  store.updateCandidate(id, { phone_call: phoneCall, note: 'Phone call placed (Sarvam Voice Agents)' });
  return phoneCall;
}

const yes = (v) => /^(yes|y|true|haan|ha|ho|हाँ|हो)$/i.test(String(v ?? '').trim());
const given = (v) => v !== undefined && v !== null && String(v).trim() !== '' && !/^(unknown|none|null|n\/a|not given|-)$/i.test(String(v).trim());

/** The answer the phone agent captured for the engine's current step (null when not captured). */
function answerFor(state, v) {
  const pick = (...keys) => keys.map((k) => v[k]).find(given) ?? null;
  switch (state.step) {
    case 'consent': return pick('consent');
    case 'area': return state.mode === 'yesno' ? pick('lives_nearby') : pick('candidate_area', 'area');
    case 'shift': return pick('shift_ok', 'night_shift_ok');
    case 'aadhaar': return pick('has_aadhaar', 'aadhaar');
    case 'age': return state.mode === 'yesno' ? pick('is_adult') : pick('age');
    case 'readback': return pick('readback_ok');
    case 'q1': return pick('role_answer_1');
    case 'q2': return pick('role_answer_2');
    case 'q3': return pick('role_answer_3');
    case 'pay': return pick('expected_pay');
    case 'join': return pick('join_date');
    case 'questions': return pick('candidate_questions') ?? 'no';
    case 'offer': return pick('accept_other_job') ?? 'no';
    case 'slot': return pick('interview_slot');
    case 'language': return pick('language');
    case 'work': return pick('job_number', 'work_type');
    case 'pick': return pick('job_number', 'job_choice');
    case 'prefer': return pick('preferred_work', 'work_type') ?? 'no';
    case 'other_roles': return pick('other_roles_ok', 'open_to_other_roles');
    case 'travel': return pick('travel_km');
    case 'terms': return pick('terms_confirmed');
    case 'pool': return pick('pool_consent', 'other_jobs_consent');
    default: return null;
  }
}

/**
 * Applies Sarvam's end-of-call webhook to an application.
 * @param payload { status, attempt_id, duration, final_agent_variables, interaction_transcript, failure_reason }
 */
export function applyPhoneResult(id, payload, now = Date.now()) {
  const c = store.getCandidate(id);
  if (!c) throw httpError(404, 'Application not found');
  const status = String(payload?.status || 'failed');
  const duration = Math.max(0, Number(payload?.duration) || 0);
  const phoneCall = { ...(c.phone_call || {}), attempt_id: payload?.attempt_id || c.phone_call?.attempt_id || null, status, duration, failure_reason: payload?.failure_reason || null, ended_at: now };
  // Already interviewed in the app (or finished): keep the record of the attempt only.
  if (c.status !== 'calling') {
    store.updateCandidate(id, { phone_call: phoneCall });
    return { applied: false, reason: 'not_waiting' };
  }
  if (status !== 'connected') {
    const retry = new Date(now + 2 * 3600 * 1000);
    const label = { no_answer: 'not answered', busy: 'line busy', failed: 'could not connect' }[status] || status;
    store.updateCandidate(id, {
      status: 'callback', called_at: now, ended_at: now, phone_call: phoneCall,
      note: `Phone call ${label}`, summary: `Phone call ${label}. Call again.`,
      retry_at: `${String(retry.getHours()).padStart(2, '0')}:${String(retry.getMinutes()).padStart(2, '0')}`,
    });
    return { applied: true, outcome: 'callback' };
  }

  const vars = {};
  for (const [k, val] of Object.entries(payload?.final_agent_variables || {})) vars[k.toLowerCase()] = typeof val === 'string' ? val : val == null ? '' : String(val);

  // Replay the captured answers through the engine.
  const ctx = ctxFor(c.job_id);
  let { state } = start(c.state, ctx);
  if (yes(vars.wants_human)) state = respond(state, { action: 'human' }, ctx).state;
  let missing = false;
  for (let i = 0; i < 120 && !state.done; i++) {
    const text = answerFor(state, vars);
    // A missing answer is silence: never a "no" that fails a must-have, never an invented "yes".
    if (!given(text)) missing = true;
    state = respond(state, given(text) ? { text: String(text).slice(0, 300), confidence: 0.95 } : missingAnswer(state.step, 0.95), ctx).state;
  }
  if (missing && !state.review.includes('Rebuilt from agent variables')) state.review.push('Rebuilt from agent variables');
  for (let i = 0; i < 2 && !state.done; i++) state = respond(state, { silence: true }, ctx).state;

  // The real conversation (English transcript from Sarvam) is what the recruiter reads and replays.
  const calledAt = now - duration * 1000;
  const lines = Array.isArray(payload?.interaction_transcript) ? payload.interaction_transcript : [];
  lines.slice(0, 200).forEach((line, i) => {
    const text = String(line?.en_text || line?.text || '').trim();
    if (!text) return;
    store.insertTurn(id, { speaker: line.role === 'user' ? 'candidate' : 'bot', step: null, text: text.slice(0, 1000), text_en: text.slice(0, 1000), kind: 'phone' }, calledAt + i * 1000);
  });
  store.updateCandidate(id, { status: 'on_call', called_at: calledAt, state, phone_call: phoneCall, note: 'Interviewed on the phone (Sarvam Voice Agents)' });
  finalize(id, state, now);
  return { applied: true, outcome: state.outcome };
}
