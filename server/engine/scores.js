// Fit % and intent %, computed by code from what the worker said. No model output reaches these
// numbers. Both are shown to the agency as estimates, with the reason for each point.
//
//   Fit %    = must-haves met / must-haves asked (from the confirmed answers).
//   Intent % = rule-based signals met / 6: wants this job, can start within 7 days, accepts the pay,
//              asked a question about the job, finished the call, open to similar roles.

import { evaluateMustHaves } from './interview.js';

const SOON = new Set(['today', 'tomorrow', 'dayafter', 'immediately', 'thisweek', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']);
const UNFINISHED = new Set(['silence', 'human', 'declined', 'opt_out', 'later', 'wrong_number']);
const MUST_LABEL = { distance: 'Lives close enough', shift: 'Shift suits', aadhaar: 'Has Aadhaar', age: 'Age in range', dates: 'Free on the dates', read: 'Can read', police: 'Will do police verification' };

/** Fit for a job from a finished (or partial) interview state. */
export function fitScore(state, job) {
  if (!job) return { pct: null, met: 0, total: 0, items: [] };
  const { evidence } = evaluateMustHaves(structuredClone(state), job);
  const items = Object.entries(evidence).map(([key, e]) => ({ key, label: MUST_LABEL[key] || key, pass: e.pass ?? null, preferred: !!e.preferred }));
  // Fit counts the must-haves only. Preferred ones are listed, and rank candidates with equal fit.
  const musts = items.filter((i) => !i.preferred);
  const total = musts.length;
  const met = musts.filter((i) => i.pass === true).length;
  const answered = items.some((i) => i.pass !== null);
  const preferredMet = items.filter((i) => i.preferred && i.pass === true).length;
  return { pct: total && answered ? Math.round((met / total) * 100) : null, met, total, items, preferredMet };
}

/** The six intent signals, each with whether it was met and why (for the dashboard). */
export function intentSignals(state, job) {
  const a = state.answers || {};
  const expected = a.pay?.value ?? null;
  const pay = job?.pay ?? null;
  const signals = [
    {
      key: 'wants_job', label: 'Wants this job',
      met: a.terms?.ok === true || !!state.slot,
      why: a.terms?.ok === true ? 'Said yes to the pay, shift and days' : state.slot ? 'Booked an interview' : a.terms?.ok === false ? 'Did not accept the terms' : 'Did not confirm',
    },
    {
      key: 'starts_soon', label: 'Can start within 7 days',
      met: SOON.has(a.join?.key),
      why: a.join?.key ? (SOON.has(a.join.key) ? 'Can join this week' : 'Joins later') : 'Join date not given',
    },
    {
      key: 'accepts_pay', label: 'Accepts the pay',
      met: expected !== null && pay ? expected <= Math.round(pay * 1.05) : a.terms?.ok === true,
      why: expected !== null && pay ? (expected <= Math.round(pay * 1.05) ? `Expects ₹${expected.toLocaleString('en-IN')}, job pays ₹${Number(pay).toLocaleString('en-IN')}` : `Expects ₹${expected.toLocaleString('en-IN')}, more than the job pays`) : a.terms?.ok === true ? 'Agreed to the pay on read-back' : 'Pay not discussed',
    },
    {
      key: 'asked_question', label: 'Asked about the job',
      met: (a.topics?.length || 0) + (a.otherQuestions?.length || 0) > 0,
      why: (a.topics?.length || 0) + (a.otherQuestions?.length || 0) > 0 ? 'Asked a question' : 'No questions',
    },
    {
      key: 'finished_call', label: 'Finished the call',
      met: !!state.done && !UNFINISHED.has(state.endReason),
      why: state.done ? (UNFINISHED.has(state.endReason) ? 'Call ended early' : 'Stayed to the end') : 'Call not finished',
    },
    {
      key: 'open_similar', label: 'Open to similar roles',
      met: a.otherRoles?.ok === true,
      why: a.otherRoles?.ok === true ? 'Would also do other kinds of work' : a.otherRoles?.ok === false ? 'Only this kind of work' : 'Not asked',
    },
  ];
  return signals;
}

export function intentScore(state, job) {
  const signals = intentSignals(state, job);
  const met = signals.filter((s) => s.met).length;
  return { pct: Math.round((met / signals.length) * 100), met, total: signals.length, signals };
}
