// Kaamyab calling workers for an agency or a shop (lead calls), on a real phone line.
//
// Every place that asks Kaamyab to call workers (Hire from the network, Skilled and Unskilled
// trades, a shop's Kaamyab leads) goes through here, so they all behave the same:
//
//   - ring:    dial each new call from the hiring line (voice-line.dialOut). A dial that fails is
//              saved on the call ('failed', or 'not_allowed' for a number outside OUTBOUND_ALLOW)
//              instead of only being logged, so the screen can say so.
//   - missed:  the worker did not pick up. That is one try; after 3 tries the lead is 'no_answer'.
//   - retries: a missed call is tried again after RETRY_AFTER (4 h, then 20 h: 3 tries in about a
//              day), and a failed dial after 30 min (3 dials at most, then 'no_answer'). A call asked
//              for outside 9 am to 8 pm India time waits ('scheduled') until 9 am. A dial with no
//              word back from Sarvam for STUCK_AFTER counts as not picked up.
//
// With no phone line set up nothing is dialled: each call waits for "Play the call (demo)".

import * as store from './db.js';
import * as net from './network.js';
import { dialOut, inboundReady } from './voice-line.js';

const MIN = 60000;
const HOUR = 60 * MIN;
export const MAX_TRIES = 3;
export const RETRY_AFTER = [4 * HOUR, 20 * HOUR];
export const FAILED_RETRY = 30 * MIN;
export const MAX_FAILS = 3;
export const CALL_HOURS = [9, 20]; // India time
export const STUCK_AFTER = 30 * MIN;

/** True between 9 am and 8 pm India time (pure). */
export function inCallHours(now) {
  const h = new Date(now + 5.5 * HOUR).getUTCHours();
  return h >= CALL_HOURS[0] && h < CALL_HOURS[1];
}

/** The next moment inside call hours, at or after `at` (pure). */
export function nextCallTime(at) {
  if (inCallHours(at)) return at;
  const ist = new Date(at + 5.5 * HOUR);
  const day = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 5.5 * HOUR;
  const nine = day + CALL_HOURS[0] * HOUR;
  return at < nine ? nine : nine + 24 * HOUR;
}

/** Rings one lead call. Never throws: a failure is saved on the call for the screen. */
export async function ring(candidateId, placeCall, now = Date.now()) {
  const c = store.getCandidate(candidateId);
  if (!c || c.status !== 'calling') return null;
  if (!inCallHours(now)) {
    const phoneCall = { ...(c.phone_call || {}), status: 'scheduled', error: null, next_try_at: nextCallTime(now) };
    store.updateCandidate(candidateId, { phone_call: phoneCall });
    return phoneCall;
  }
  try {
    return await dialOut(candidateId, placeCall, now);
  } catch (e) {
    const notAllowed = e.status === 403;
    const fails = (c.phone_call?.fails || 0) + 1;
    const phoneCall = {
      ...(c.phone_call || {}), status: notAllowed ? 'not_allowed' : 'failed', error: String(e.message || 'Call failed').slice(0, 200), at: now, fails,
      next_try_at: notAllowed || fails >= MAX_FAILS ? null : nextCallTime(now + FAILED_RETRY),
    };
    store.updateCandidate(candidateId, { phone_call: phoneCall });
    if (!notAllowed) console.error('Lead call failed:', e.message);
    // Could not dial three times: stop, so the agency can call again later.
    if (!notAllowed && fails >= MAX_FAILS) giveUp(c, now);
    return phoneCall;
  }
}

function giveUp(c, now) {
  const lr = c.lead_request_id ? net.getLeadRequest(c.lead_request_id) : null;
  if (lr && lr.status === 'calling') net.setLeadTries(lr.id, lr.tries, 'no_answer', now);
  store.updateCandidate(c.id, { status: 'callback', note: 'Could not place the call' });
}

/** Rings the calls just requested, when a phone line is set up. */
export function ringAll(leadRequests, placeCall, now = Date.now()) {
  if (!inboundReady()) return;
  for (const lr of leadRequests) ring(lr.candidate_id, placeCall, now);
}

/**
 * The worker did not pick up (or the line dropped before the call started). Counts one try; the
 * lead stays 'calling' with the next try time, or becomes 'no_answer' after the third.
 */
export function missed(candidateId, now = Date.now()) {
  const c = store.getCandidate(candidateId);
  if (!c?.lead_request_id || c.status !== 'calling') return null;
  const lr = net.getLeadRequest(c.lead_request_id);
  if (!lr || lr.status !== 'calling') return lr;
  const tries = lr.tries + 1;
  const last = tries >= MAX_TRIES;
  net.setLeadTries(lr.id, tries, last ? 'no_answer' : 'calling', now);
  store.updateCandidate(candidateId, {
    status: last ? 'callback' : 'calling',
    note: last ? 'No answer after 3 tries' : 'Did not pick up',
    phone_call: { ...(c.phone_call || {}), status: 'no_answer', ended_at: now, tries, next_try_at: last ? null : nextCallTime(now + RETRY_AFTER[tries - 1]) },
  });
  return net.getLeadRequest(lr.id);
}

/** Lead calls whose next try is due now (pure over the stored calls). */
export function dueCalls(now = Date.now()) {
  if (!inCallHours(now)) return [];
  return store.listCandidates().filter((c) => c.lead_request_id && c.status === 'calling'
    && ['no_answer', 'failed', 'scheduled'].includes(c.phone_call?.status) && c.phone_call.next_try_at && c.phone_call.next_try_at <= now);
}

/** Lead calls dialled long ago with no word back from Sarvam (pure over the stored calls). */
export function stuckCalls(now = Date.now()) {
  return store.listCandidates().filter((c) => c.lead_request_id && c.status === 'calling'
    && c.phone_call?.status === 'dialing' && now - (c.phone_call.at || 0) > STUCK_AFTER);
}

/** Tries again every call that is due. Run every few minutes while a phone line is set up. */
export async function retryDue(placeCall, now = Date.now()) {
  if (!inboundReady()) return 0;
  for (const c of stuckCalls(now)) missed(c.id, now);
  const due = dueCalls(now);
  for (const c of due) await ring(c.id, placeCall, now);
  return due.length;
}
