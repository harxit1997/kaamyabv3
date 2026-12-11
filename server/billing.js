// Packs and the monthly bill. The agency pays for shortlisted candidates, not for calls.
// Every rule here is plain code with a unit test (tests/billing.test.js). Payments are recorded
// only (billing_events); nothing is charged yet.
//
//   - A pack runs for 30 days and gives N shortlisted candidates and 3 calls per candidate.
//   - The free trial is 5 candidates (20 calls) in total and does not renew.
//   - A candidate counts when the engine shortlists them (status fit or rematched).
//   - A worker from the Kaamyab network who says yes costs YES_FEE (₹499) and does not use the pack.
//   - Calling a worker from the Kaamyab network needs a contacts plan (CONTACT_PLANS): each worker
//     Kaamyab calls for a job uses 1 contact. The agency's own past callers are free to call.
//     Every agency gets FREE_CONTACTS (3) once, to try it; they do not run out.
//   - Unused candidates carry over for one period (not from the free trial).
//   - Past the pack: ₹100 per extra candidate, ₹25 per extra call.
//   - A job where callers keep failing a must-have gets a warning that names it.

import { tx as say } from './admin-text.js';
import * as store from './db.js';
import * as net from './network.js';

export const DAY = 86400000;
export const PERIOD_DAYS = 30;
export const CALLS_PER_CANDIDATE = 3;
export const NETWORK_WEIGHT = 0;
export const YES_FEE = 499;
export const CONTACT_DAYS = 30;
// Every agency gets a few contacts once, to try the network before paying. They do not run out.
export const FREE_CONTACTS = 3;
export const CONTACT_PLANS = {
  c10: { key: 'c10', price: 100, contacts: 10 },
  c25: { key: 'c25', price: 225, contacts: 25 },
  c50: { key: 'c50', price: 399, contacts: 50 },
};
export const EXTRA_CANDIDATE = 100;
export const EXTRA_CALL = 25;

export const PACKS = {
  trial: { key: 'trial', name: 'Free trial', price: 0, candidates: 5, calls: 20 },
  starter: { key: 'starter', name: 'Starter', price: 2999, candidates: 30, calls: 30 * CALLS_PER_CANDIDATE + 10 },
  growth: { key: 'growth', name: 'Growth', price: 8999, candidates: 100, calls: 100 * CALLS_PER_CANDIDATE },
  pro: { key: 'pro', name: 'Pro', price: 19999, candidates: 250, calls: 250 * CALLS_PER_CANDIDATE },
};
export const PAID = ['starter', 'growth', 'pro'];
// What one recruiter costs, for the comparison on the plan screen.
export const RECRUITER_MONTH = 25000;

const SHORTLISTED = new Set(['fit', 'rematched']);

/**
 * The bill for one period (pure).
 * @returns {{ allowance, callsAllowed, left, callsLeft, extraCandidates, extraCalls, extra, total, over }}
 */
export function computeBill({ pack, carried = 0, shortlisted = 0, calls = 0, yesLeads = 0, contactsBought = 0 }) {
  const p = PACKS[pack] || PACKS.trial;
  const carry = p.key === 'trial' ? 0 : Math.max(0, Math.min(carried, p.candidates));
  const allowance = p.candidates + carry;
  const callsAllowed = p.calls + carry * CALLS_PER_CANDIDATE;
  const extraCandidates = Math.max(0, shortlisted - allowance);
  const extraCalls = Math.max(0, calls - callsAllowed);
  const extra = extraCandidates * EXTRA_CANDIDATE + extraCalls * EXTRA_CALL;
  const yesFees = yesLeads * YES_FEE;
  return {
    allowance, callsAllowed, carried: carry,
    left: Math.max(0, allowance - shortlisted), callsLeft: Math.max(0, callsAllowed - calls),
    extraCandidates, extraCalls, extra, yesLeads, yesFees, contactsBought, total: p.price + extra + yesFees + contactsBought,
    over: extraCandidates > 0 || extraCalls > 0,
  };
}

/** Which 30-day period `now` falls in, counted from the day the plan started (pure). */
export function periodOf(since, now) {
  const n = Math.max(0, Math.floor((now - since) / (PERIOD_DAYS * DAY)));
  const start = since + n * PERIOD_DAYS * DAY;
  return { index: n, start, end: start + PERIOD_DAYS * DAY };
}

/** How many candidates a shortlisted call uses: none for a Kaamyab network lead (it costs YES_FEE instead), else 1 (pure). */
export function weightOf(c, leadRequest) {
  return leadRequest?.network ? NETWORK_WEIGHT : 1;
}

const leadOf = (c) => (c.lead_request_id ? net.getLeadRequest(c.lead_request_id) : null);

/** Shortlisted candidates (weighted) and answered calls of one agency in [from, to). */
export function usage(agencyId, from, to, cands = agencyCandidates(agencyId)) {
  let shortlisted = 0;
  let network = 0;
  let calls = 0;
  for (const c of cands) {
    if (c.called_at && c.called_at >= from && c.called_at < to) calls += 1;
    const at = c.ended_at || c.called_at;
    if (SHORTLISTED.has(c.status) && at && at >= from && at < to) {
      const w = weightOf(c, leadOf(c));
      shortlisted += w;
      if (leadOf(c)?.network) network += 1;
    }
  }
  return { shortlisted, network, calls };
}

function agencyCandidates(agencyId) {
  const jobIds = new Set(store.listJobs().filter((j) => (j.agency_id || 'quickstaff') === agencyId).map((j) => j.id));
  return store.listCandidates().filter((c) => (c.agency_id || 'quickstaff') === agencyId || jobIds.has(c.job_id));
}

/** The agency's plan record: { pack, since }. A new agency starts on the free trial. */
export function planOf(agency) {
  const p = agency?.plan;
  if (p && PACKS[p.pack] && p.since) return p;
  return { pack: 'trial', since: agency?.created_at || Date.now() };
}

/**
 * Must-have that most callers of a job fail, when too few pass (pure). Warns when at least 6
 * finished calls and fewer than 1 in CALLS_PER_CANDIDATE was shortlisted.
 */
export function fitWarning(cands) {
  const finished = cands.filter((c) => c.state?.done);
  if (finished.length < 6) return null;
  const passed = finished.filter((c) => SHORTLISTED.has(c.status)).length;
  if (passed * CALLS_PER_CANDIDATE >= finished.length) return null;
  const count = {};
  for (const c of finished) for (const m of c.state?.failed || []) count[m] = (count[m] || 0) + 1;
  const [must, n] = Object.entries(count).sort((a, b) => b[1] - a[1])[0] || [];
  if (!must) return null;
  return { must, failed: n, of: finished.length, passed };
}

/** Everything the plan screen and Today need about the agency's pack. */
export function planView(agencyId, now = Date.now()) {
  const agency = net.getAgency(agencyId);
  const plan = planOf(agency);
  const pack = PACKS[plan.pack];
  // The free trial is 5 candidates in total, not every 30 days.
  const period = plan.pack === 'trial' ? { index: 0, start: plan.since, end: Math.max(now + 1, plan.since + PERIOD_DAYS * DAY) } : periodOf(plan.since, now);
  const cands = agencyCandidates(agencyId);
  const used = usage(agencyId, period.start, period.end, cands);
  // Carry-over: what the previous period of the same paid pack left unused.
  let carried = 0;
  if (period.index > 0 && PAID.includes(plan.pack)) {
    const prev = usage(agencyId, period.start - PERIOD_DAYS * DAY, period.start, cands);
    carried = Math.max(0, pack.candidates - prev.shortlisted);
  }
  const ev = (kind) => net.billingEvents(agencyId, kind).filter((e) => e.at >= period.start && e.at < period.end);
  const yesLeads = ev('lead_unlocked').length;
  const contactsBought = ev('contacts_bought').reduce((n, e) => n + e.amount, 0);
  const bill = computeBill({ pack: plan.pack, carried, shortlisted: used.shortlisted, calls: used.calls, yesLeads, contactsBought });
  return {
    pack: { ...pack, name: say(pack.name) }, since: plan.since, period: { start: period.start, end: period.end, renewsOn: period.end },
    used, bill,
    perCandidate: pack.candidates ? Math.round(pack.price / pack.candidates) : 0,
    low: bill.left <= Math.max(2, Math.ceil(bill.allowance * 0.1)),
    packs: Object.values(PACKS).filter((p) => p.key !== 'trial').map((p) => ({ ...p, perCandidate: Math.round(p.price / p.candidates), current: p.key === plan.pack })),
    contacts: contactsView(agencyId, now),
    rules: { yesFee: YES_FEE, contactDays: CONTACT_DAYS, extraCandidate: EXTRA_CANDIDATE, extraCall: EXTRA_CALL, callsPerCandidate: CALLS_PER_CANDIDATE, recruiterMonth: RECRUITER_MONTH, periodDays: PERIOD_DAYS },
  };
}

/** The agency picks a pack. Recorded only: no payment is taken yet. Starts a new 30-day period. */
export function choosePack(agencyId, packKey, now = Date.now()) {
  if (!PAID.includes(packKey)) throw Object.assign(new Error('Unknown pack'), { status: 400 });
  const agency = net.getAgency(agencyId);
  if (!agency) throw Object.assign(new Error('Agency not found'), { status: 404 });
  net.updateAgency(agencyId, { plan: { pack: packKey, since: now } });
  net.logBilling(agencyId, 'pack_chosen', packKey, PACKS[packKey].price, now);
  return planView(agencyId, now);
}

// ------------------------------------------------------------------ contacts for the Kaamyab network

/**
 * Contacts left (pure). Each purchase { at, contacts, until? } lasts CONTACT_DAYS unless it says until. Each use (a time) takes
 * one contact from the oldest purchase that was live then and still had some.
 * @returns {{ left, total, used, expiresOn }}
 */
export function contactBalance(purchases, uses, now) {
  const live = [...purchases].sort((a, b) => a.at - b.at).map((p) => ({ ...p, until: p.until ?? p.at + CONTACT_DAYS * DAY, rest: p.contacts }));
  for (const at of [...uses].sort((a, b) => a - b)) {
    const p = live.find((x) => x.at <= at && at < x.until && x.rest > 0);
    if (p) p.rest -= 1;
  }
  const open = live.filter((p) => p.until > now);
  const left = open.reduce((n, p) => n + p.rest, 0);
  const total = open.reduce((n, p) => n + p.contacts, 0);
  const next = open.filter((p) => p.rest > 0 && Number.isFinite(p.until)).sort((a, b) => a.until - b.until)[0];
  return { left, total, used: total - left, expiresOn: next ? next.until : null };
}

/** Contacts the agency has left, and the plans it can buy. */
export function contactsView(agencyId, now = Date.now()) {
  const free = { at: 0, contacts: FREE_CONTACTS, until: Infinity };
  const purchases = [free, ...net.billingEvents(agencyId, 'contacts_bought').map((e) => ({ at: e.at, contacts: CONTACT_PLANS[e.ref]?.contacts || 0 }))];
  const uses = net.billingEvents(agencyId, 'contact_used').map((e) => e.at);
  return {
    ...contactBalance(purchases, uses, now),
    yesFee: YES_FEE, days: CONTACT_DAYS, free: FREE_CONTACTS,
    plans: Object.values(CONTACT_PLANS).map((p) => ({ ...p, perContact: Math.round(p.price / p.contacts) })),
  };
}

/** The agency buys a contacts plan. Recorded only: no payment is taken yet. */
export function buyContacts(agencyId, key, now = Date.now()) {
  if (!CONTACT_PLANS[key]) throw Object.assign(new Error('Unknown plan'), { status: 400 });
  if (!net.getAgency(agencyId)) throw Object.assign(new Error('Agency not found'), { status: 404 });
  net.logBilling(agencyId, 'contacts_bought', key, CONTACT_PLANS[key].price, now);
  return contactsView(agencyId, now);
}

/**
 * Kaamyab calls the picked workers about a job. Workers from the Kaamyab network need a contact each
 * (calling the same worker again for the same job is free); the agency's own past callers are free.
 * Refuses the whole request (402) when there are too few contacts left.
 */
export function callLeads(agencyId, jobId, workerIds, now = Date.now(), { any = false } = {}) {
  const source = any
    ? new Map([...net.anyEligible(agencyId, jobId, workerIds, now)].map(([id, r]) => [id, r.source]))
    : (() => { const { own, network, called } = net.softLeads(agencyId, jobId, now); return new Map([...own, ...network, ...called].map((r) => [r.id, r.source])); })();
  const paid = new Set(net.billingEvents(agencyId, 'contact_used').map((e) => e.ref));
  const key = (wid) => `${jobId}:${wid}`;
  const need = [...new Set(workerIds)].filter((wid) => source.get(wid) === 'network' && !paid.has(key(wid))).length;
  const { left } = contactsView(agencyId, now);
  if (need > left) {
    throw Object.assign(new Error(say(left ? 'You picked {n} workers from the Kaamyab network and have {left} contacts left. Buy more contacts on the Plan page.' : 'Calling workers from the Kaamyab network needs contacts. Buy a contacts plan on the Plan page.', { n: need, left })), { status: 402, code: 'contacts' });
  }
  const made = net.requestLeads(agencyId, jobId, workerIds, now, { any });
  for (const lr of made) if (lr.network && !paid.has(key(lr.worker_id))) net.logBilling(agencyId, 'contact_used', key(lr.worker_id), 0, now);
  return made;
}
