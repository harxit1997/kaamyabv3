// v3: workers, soft leads, placements and the billing log.
//
// Rules (CLAUDE.md, "Data" and "Soft leads"):
//  - One worker row per phone number. A second call from the same number updates it.
//  - Joining a job sets the worker to `placed` in the same transaction. Placed workers never appear
//    in soft leads, for any agency.
//  - A worker is `available` again only when they call and ask for work, or a check-in finds they left.
//  - Soft leads: consent to other jobs is yes, status is available, active in the last 30 days, and no
//    open placement anywhere. The agency sees a masked row. The phone number unlocks only after the
//    worker says yes to the new job on a Kaamyab call (revealContact).
//  - Billing is recorded, never charged: lead requests, unlocks, joins, interview minutes.

import { reqLang } from './admin-lang.js';
import { tx as say } from './admin-text.js';
import { randomUUID } from 'node:crypto';
import { db } from './db.js';
import * as store from './db.js';
import { AREA_BY_KEY, areaName, distanceKm } from './engine/areas.js';
import { createState } from './engine/interview.js';
import { extractNumbers } from './engine/extract.js';
import { fitScore, intentScore } from './engine/scores.js';
import { ROLES, roleName } from './engine/i18n.js';

export const DAY = 86400000;
export const ACTIVE_DAYS = 30;
const parse = (s, fallback = null) => { try { return s ? JSON.parse(s) : fallback; } catch { return fallback; } };
const httpError = (status, message) => Object.assign(new Error(message), { status });

function tx(fn) {
  if (db.isTransaction) return fn(); // already inside the caller's transaction: one commit for both
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// ------------------------------------------------------------------ agencies

const rowToAgency = (r) => (r ? { ...r, ...parse(r.data, {}), data: undefined } : null);
export function insertAgency(a, now = Date.now()) {
  db.prepare('INSERT INTO agencies (id, slug, name, city, hiring_number, recruiter, mobile, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(a.id, a.slug, a.name, a.city, a.hiring_number, a.recruiter ?? null, a.mobile ?? null, JSON.stringify(a.data || {}), now);
}
export const getAgency = (id) => rowToAgency(db.prepare('SELECT * FROM agencies WHERE id = ?').get(id));
export const getAgencyBySlug = (slug) => rowToAgency(db.prepare('SELECT * FROM agencies WHERE slug = ?').get(slug));
export const listAgencies = () => db.prepare('SELECT * FROM agencies ORDER BY created_at').all().map(rowToAgency);
export function updateAgency(id, patch) {
  const a = getAgency(id);
  if (!a) return null;
  const { id: _i, slug: _s, created_at: _c, ...rest } = { ...a, ...patch };
  const cols = ['name', 'city', 'hiring_number', 'recruiter', 'mobile'];
  const data = Object.fromEntries(Object.entries(rest).filter(([k]) => !cols.includes(k) && k !== 'data'));
  db.prepare('UPDATE agencies SET name = ?, city = ?, hiring_number = ?, recruiter = ?, mobile = ?, data = ? WHERE id = ?')
    .run(rest.name, rest.city, rest.hiring_number, rest.recruiter ?? null, rest.mobile ?? null, JSON.stringify(data), id);
  return getAgency(id);
}
const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);
/** The agency whose hiring line was dialled (matches the last 10 digits). */
export function agencyByNumber(number) {
  const d = digits(number);
  return d ? listAgencies().find((a) => digits(a.hiring_number) === d) || null : null;
}

// ------------------------------------------------------------------ workers

const rowToWorker = (r) => (r ? { ...r, roles: parse(r.roles, []), trade_info: parse(r.trade_info, null), availability: parse(r.availability, null), aadhaar: r.aadhaar === null ? null : !!r.aadhaar, night_ok: r.night_ok === null ? null : !!r.night_ok, consent: r.consent === null ? null : !!r.consent } : null);
export const getWorker = (id) => rowToWorker(db.prepare('SELECT * FROM workers WHERE id = ?').get(id));
export const workerByPhone = (phone) => rowToWorker(db.prepare('SELECT * FROM workers WHERE phone = ?').get(digits(phone)));
export const workerByReferral = (code) => rowToWorker(db.prepare('SELECT * FROM workers WHERE referral_code = ?').get(String(code || '').toUpperCase()));
export const listWorkers = () => db.prepare('SELECT * FROM workers').all().map(rowToWorker);

const W_COLS = ['phone', 'name', 'lang', 'area_key', 'roles', 'experience_years', 'age', 'aadhaar', 'night_ok', 'expected_pay', 'join_key', 'travel_km', 'consent', 'consent_call_id', 'consent_at', 'status', 'intent_pct', 'intent', 'last_active_at', 'source', 'first_agency_id', 'referral_code', 'skills', 'trade_info', 'wanted_work', 'work_history', 'availability'];
const wVal = (k, v) => (v === undefined ? null : k === 'roles' || k === 'trade_info' || k === 'availability' ? JSON.stringify(v ?? null) : typeof v === 'boolean' ? (v ? 1 : 0) : v);

export function insertWorker(w, now = Date.now()) {
  const id = w.id || `w-${randomUUID().slice(0, 8)}`;
  const row = { status: 'available', ...w, phone: digits(w.phone), referral_code: w.referral_code || referralCodeFor(id) };
  db.prepare(`INSERT INTO workers (id, ${W_COLS.join(',')}, created_at) VALUES (?, ${W_COLS.map(() => '?').join(',')}, ?)`)
    .run(id, ...W_COLS.map((k) => wVal(k, row[k])), w.created_at ?? now);
  return getWorker(id);
}
export function updateWorker(id, patch) {
  const keys = Object.keys(patch).filter((k) => W_COLS.includes(k));
  if (!keys.length) return getWorker(id);
  db.prepare(`UPDATE workers SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => wVal(k, patch[k])), id);
  return getWorker(id);
}
function referralCodeFor(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `K${h.toString(36).toUpperCase().padStart(5, '0').slice(0, 5)}`;
}

/** "Sandeep K." */
export function maskedName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Caller';
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
}

/** Years of experience from an answer like "Two years at a mall" / "दोन वर्षं" (null when not said). */
export function experienceYears(texts, lang) {
  for (const t of texts.filter(Boolean)) {
    if (!/(year|yr|saal|sal|varsh|वर्ष|साल|बरस)/i.test(t)) continue;
    const n = extractNumbers(t, /[a-z]/i.test(t) ? 'en' : lang).find((x) => x > 0 && x <= 40);
    if (n) return n;
  }
  return null;
}

/**
 * The status a worker has after a call (pure; unit-tested).
 * prev: current status or null; call: { outcome, endReason, optOut, flow, slot }
 */
export function statusAfterCall(prev, call) {
  if (call.optOut) return 'not_looking';
  if (call.flow === 'invite') {
    // A pool invite: they did not call to ask for work. Booking an interview moves them on.
    if (call.slot && ['fit', 'rematched', 'review'].includes(call.outcome)) return 'interviewing';
    return prev || 'available';
  }
  if (call.slot && ['fit', 'rematched', 'review'].includes(call.outcome)) return 'interviewing';
  // They called the hiring line (or opted in on the app) and asked for work.
  return 'available';
}

/** Saves what a finished call told us about the worker; returns the worker. */
export function recordWorker(candidateId, now = Date.now()) {
  const c = store.getCandidate(candidateId);
  if (!c || !c.phone) return null;
  const s = c.state || {};
  const a = s.answers || {};
  const job = store.getJob(c.rematch_job_id || c.job_id);
  const prev = workerByPhone(c.phone);
  const roles = new Set(prev?.roles || []);
  if (job && (a.terms?.ok !== false) && s.endReason !== 'declined') roles.add(job.role_key);
  for (const r of a.otherRoles?.ok ? (a.otherRoles.roles.length ? a.otherRoles.roles : ['security_guard', 'housekeeping', 'warehouse']) : []) roles.add(r);
  for (const r of [...(a.work?.roles || []), ...(a.wantedWork?.roles || [])]) if (r !== 'any') roles.add(r);
  const fit = job ? fitScore(s, job) : null;
  const intent = job ? intentScore(s, job) : null;
  const patch = {
    name: a.name?.value || (c.name && c.name !== 'Caller' ? c.name : prev?.name) || null,
    lang: s.lang || c.lang,
    area_key: a.area?.key || prev?.area_key || null,
    roles: [...roles],
    experience_years: experienceYears([a.experience?.text, a.q2?.text_en, a.q2?.text, a.q1?.text_en], s.lang) ?? prev?.experience_years ?? null,
    age: a.age?.value ?? prev?.age ?? null,
    aadhaar: a.aadhaar?.has ?? prev?.aadhaar ?? null,
    night_ok: job?.shift_type === 'night' && a.shift ? a.shift.ok : prev?.night_ok ?? null,
    expected_pay: a.pay?.value ?? prev?.expected_pay ?? null,
    join_key: a.join?.key ?? prev?.join_key ?? null,
    travel_km: a.travel?.km ?? prev?.travel_km ?? null,
    wanted_work: (a.wantedWork?.text || '').slice(0, 200) || prev?.wanted_work || null,
    work_history: (a.experience && !a.experience.skipped ? a.experience.text : '').slice(0, 300) || prev?.work_history || null,
    last_active_at: now,
    intent_pct: intent?.pct ?? prev?.intent_pct ?? null,
    intent: intent ? intent.signals.filter((x) => x.met).map((x) => x.label).join(', ') : prev?.intent ?? null,
  };
  if (a.pool && a.pool.consent !== null && a.pool.consent !== undefined) Object.assign(patch, { consent: a.pool.consent, consent_call_id: c.id, consent_at: a.pool.at || now });
  const status = statusAfterCall(prev?.status || null, { outcome: s.outcome, endReason: s.endReason, optOut: !!s.optOut, flow: s.flow, slot: s.slot });
  return tx(() => {
    let w;
    if (prev) {
      // Placed, and now calling to ask for work: they left the job. Close the open placement.
      if (prev.status === 'placed' && status === 'available' && s.flow !== 'invite') {
        db.prepare("UPDATE placements SET status = 'left', left_at = ?, note = 'Called the hiring line for work' WHERE worker_id = ? AND status = 'working'").run(now, prev.id);
      }
      w = updateWorker(prev.id, { ...patch, status: prev.status === 'placed' && s.flow === 'invite' ? 'placed' : status });
    } else {
      w = insertWorker({ ...patch, phone: c.phone, status, source: c.channel || 'app', first_agency_id: c.agency_id || 'quickstaff' }, now);
    }
    store.updateCandidate(candidateId, { worker_id: w.id, fit_pct: fit?.pct ?? null, intent_pct: intent?.pct ?? null });
    return w;
  });
}

// ------------------------------------------------------------------ soft leads

/** Whether a worker may appear in soft leads (pure; unit-tested). */
export function eligibleForLeads(w, { now = Date.now(), openPlacement = false } = {}) {
  if (!w) return false;
  if (w.consent !== true) return false;
  if (w.status !== 'available') return false;
  if (!w.last_active_at || now - w.last_active_at > ACTIVE_DAYS * DAY) return false;
  if (openPlacement) return false;
  return true;
}
const hasOpenPlacement = (workerId) => !!db.prepare("SELECT 1 FROM placements WHERE worker_id = ? AND status = 'working' LIMIT 1").get(workerId);

/** Fit for a new job from a stored profile (must-haves known from earlier calls). */
export function profileFit(w, job) {
  const items = [];
  const m = job.must_haves || {};
  if (m.distance !== false) {
    const km = distanceKm(AREA_BY_KEY[w.area_key], AREA_BY_KEY[job.area_key]);
    items.push({ key: 'distance', pass: km === null ? null : km <= (job.max_km || 10), km });
  }
  if (m.shift !== false) items.push({ key: 'shift', pass: job.shift_type === 'night' ? w.night_ok : true });
  if (m.aadhaar !== false) items.push({ key: 'aadhaar', pass: w.aadhaar });
  if (m.age !== false) items.push({ key: 'age', pass: w.age ? w.age >= (job.age_min || 18) && (!job.age_max || w.age <= job.age_max) : null });
  const met = items.filter((i) => i.pass === true).length;
  return { pct: items.length ? Math.round((met / items.length) * 100) : 0, met, total: items.length, items, km: items.find((i) => i.key === 'distance')?.km ?? null };
}

const roleMatches = (w, job) => {
  const fam = { picker: 'warehouse', packer: 'warehouse', loader: 'warehouse', security_supervisor: 'security_guard' };
  const want = new Set([job.role_key, fam[job.role_key]].filter(Boolean));
  return (w.roles || []).some((r) => want.has(r) || want.has(fam[r]));
};

// Channels where the worker phoned in themselves, so the number is known to be theirs.
const PHONE_CHANNELS = new Set(['inbound_call', 'missed_call', 'call_me', 'referral', 'whatsapp_link', 'portal', 'network', 'pool_invite']);

/**
 * Skilled trades on the Kaamyab network (barbers, cooks, carpenters, plumbers, electricians): masked
 * profiles any agency can browse. Same rules as soft leads: consent, available, active in 30 days.
 * The only check shown is that the worker called from this number.
 */
/**
 * Kaamyab leads by kind of work, not tied to one job. kind 'skilled': the trades (barber, cook, ...);
 * kind 'unskilled': everyday work (security guard / watchman, housekeeping / cleaner / sweeper,
 * warehouse, delivery, hotel and shop helpers, gardener, ...).
 */
export function tradeLeads(agencyId, { trade = null, kind = 'skilled', now = Date.now() } = {}) {
  const trades = Object.entries(ROLES).filter(([, r]) => !!r.trade === (kind === 'skilled')).map(([k]) => k);
  const jobs = store.listJobs().filter((j) => (j.agency_id || 'quickstaff') === agencyId && j.status === 'open');
  const requested = new Set(db.prepare('SELECT worker_id FROM lead_requests WHERE agency_id = ?').all(agencyId).map((r) => r.worker_id));
  const rows = [];
  for (const w of listWorkers()) {
    const mine = (w.roles || []).filter((r) => trades.includes(r));
    if (!mine.length || (trade && !mine.includes(trade))) continue;
    if (w.status === 'placed' || hasOpenPlacement(w.id) || !eligibleForLeads(w, { now })) continue;
    const job = jobs.find((j) => mine.includes(j.role_key));
    const info = w.trade_info || {};
    rows.push({
      id: w.id, name: maskedName(w.name), trade: mine.map((r) => roleName(r, reqLang())).join(', '), tradeKeys: mine,
      area: areaName(w.area_key, reqLang()), experience: w.experience_years, skills: w.skills || '', languages: [w.lang].filter(Boolean),
      level: info.level || null, tools: info.tools ?? null, lastPlace: info.lastPlace || null, workType: info.workType || null,
      payUnit: info.payUnit || 'month', travelKm: w.travel_km ?? null, age: w.age ?? null, aadhaar: w.aadhaar ?? null,
      expectedPay: w.expected_pay, joinKey: w.join_key, lastActive: w.last_active_at,
      // The last availability call: { status: 'available'|'not_available', at } (null: never checked).
      checked: w.availability || null, wantedWork: w.wanted_work || null, workHistory: w.work_history || null,
      phoneChecked: PHONE_CHANNELS.has(w.source), source: (w.first_agency_id || 'quickstaff') === agencyId ? 'own' : 'network',
      jobId: job?.id || null, asked: requested.has(w.id),
    });
  }
  rows.sort((a, b) => b.lastActive - a.lastActive);
  return { trades: trades.map((k) => ({ key: k, name: roleName(k, reqLang()), count: rows.filter((r) => r.tradeKeys.includes(k)).length })), workers: rows };
}

/** For the job picker on Kaamyab leads: how many workers each open job could call, most first. */
export function leadSummary(agencyId, now = Date.now()) {
  return store.listJobs()
    .filter((j) => (j.agency_id || 'quickstaff') === agencyId && j.status === 'open')
    .map((j) => { const { own, network } = softLeads(agencyId, j.id, now); return { jobId: j.id, number: j.number, own: own.length, network: network.length }; })
    .sort((a, b) => (b.own + b.network) - (a.own + a.network) || Number(b.number) - Number(a.number));
}

/** Masked soft leads for a job: the agency's own callers (free) and the Kaamyab network (lead pack). */
export function softLeads(agencyId, jobId, now = Date.now()) {
  const job = store.getJob(jobId);
  if (!job || (job.agency_id || 'quickstaff') !== agencyId) throw httpError(404, 'Job not found');
  const already = new Set(db.prepare('SELECT worker_id FROM candidates WHERE (job_id = ? OR rematch_job_id = ?) AND worker_id IS NOT NULL').all(jobId, jobId).map((r) => r.worker_id));
  const requested = new Set(db.prepare('SELECT worker_id FROM lead_requests WHERE job_id = ?').all(jobId).map((r) => r.worker_id));
  const all = listWorkers();
  let hiddenPlaced = 0;
  const rows = [];
  for (const w of all) {
    if (w.status === 'placed' || hasOpenPlacement(w.id)) { hiddenPlaced++; continue; }
    if (!eligibleForLeads(w, { now })) continue;
    if (already.has(w.id) || requested.has(w.id) || !roleMatches(w, job)) continue;
    const fit = profileFit(w, job);
    if (fit.km !== null && fit.km > Math.max(30, (job.max_km || 10) * 2)) continue;
    rows.push({
      id: w.id,
      name: maskedName(w.name),
      area: areaName(w.area_key, reqLang()),
      km: fit.km,
      roles: (w.roles || []).map((r) => (r === 'warehouse' ? say('Warehouse') : roleName(r, reqLang()))),
      experience: w.experience_years,
      languages: [w.lang].filter(Boolean),
      checked: w.availability || null,
      fit: fit.pct,
      fitDetail: say('{met} of {total} must-haves from the last call', { met: fit.met, total: fit.total }),
      intent: w.intent_pct ?? 0,
      intentDetail: w.intent || '',
      lastActive: w.last_active_at,
      source: (w.first_agency_id || 'quickstaff') === agencyId ? 'own' : 'network',
    });
  }
  rows.sort((a, b) => b.fit - a.fit || b.intent - a.intent || b.lastActive - a.lastActive);
  return { job: { id: job.id, number: job.number }, own: rows.filter((r) => r.source === 'own'), network: rows.filter((r) => r.source === 'network'), hiddenPlaced };
}

// ------------------------------------------------------------------ lead requests

const rowToLead = (r) => (r ? { ...r, network: !!r.network } : null);
export const getLeadRequest = (id) => rowToLead(db.prepare('SELECT * FROM lead_requests WHERE id = ?').get(id));

export function logBilling(agencyId, kind, ref = null, amount = 0, at = Date.now()) {
  db.prepare('INSERT INTO billing_events (agency_id, kind, ref, amount, at) VALUES (?, ?, ?, ?, ?)').run(agencyId, kind, ref, amount, at);
}

/**
 * The agency picked soft leads: Kaamyab will call each one about the job. Creates a pool-invite call
 * per worker (status `calling`). Returns the new lead requests.
 */
export function requestLeads(agencyId, jobId, workerIds, now = Date.now()) {
  const { own, network } = softLeads(agencyId, jobId, now);
  const allowed = new Map([...own, ...network].map((r) => [r.id, r]));
  const job = store.getJob(jobId);
  const out = [];
  for (const wid of [...new Set(workerIds)].slice(0, 50)) {
    const lead = allowed.get(wid);
    if (!lead) continue; // no longer eligible (placed, said no, already asked)
    const w = getWorker(wid);
    const id = `lr-${randomUUID().slice(0, 8)}`;
    const cid = randomUUID().slice(0, 8);
    tx(() => {
      db.prepare('INSERT INTO lead_requests (id, agency_id, job_id, worker_id, candidate_id, network, status, tries, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)')
        .run(id, agencyId, jobId, wid, cid, lead.source === 'network' ? 1 : 0, 'calling', now, now);
      store.insertCandidate({
        id: cid, name: w.name || 'Worker', phone: w.phone, lang: job.languages?.includes(w.lang) ? w.lang : job.languages?.[0] || 'hi', job_id: jobId, status: 'calling', applied_at: now,
        state: createState({ job: { ...job, id: jobId }, lang: job.languages?.includes(w.lang) ? w.lang : 'hi', name: w.name, flow: 'invite' }),
        worker_id: wid, agency_id: agencyId, channel: lead.source === 'network' ? 'network' : 'pool_invite', lead_request_id: id,
      });
      logBilling(agencyId, 'lead_request', id, 0, now);
    });
    out.push(getLeadRequest(id));
  }
  return out;
}

/**
 * Before ringing a lead again: a call left half-done (the demo was opened in the browser, or a
 * dial failed) starts over, so the phone call can go out. A finished call is left alone.
 */
export function resetLeadCall(leadRequestId, now = Date.now()) {
  const lr = getLeadRequest(leadRequestId);
  const c = lr && store.getCandidate(lr.candidate_id);
  if (!c || lr.status !== 'calling' || c.state?.done) return false;
  if (c.status === 'calling') return false; // never started: nothing to reset
  const job = store.getJob(lr.job_id);
  const w = getWorker(lr.worker_id);
  store.updateCandidate(c.id, {
    status: 'calling', phone_call: null,
    state: createState({ job: { ...job, id: lr.job_id }, lang: c.lang, name: w?.name, flow: 'invite' }),
  });
  return true;
}

/** What a finished pool-invite call means for its lead request (pure; unit-tested). */
export function leadOutcome(state) {
  if (!state?.done) return 'calling';
  if (state.optOut || state.endReason === 'declined') return 'declined';
  if (state.endReason === 'silence') return 'no_answer';
  return 'accepted';
}

export function applyLeadResult(candidateId, now = Date.now()) {
  const c = store.getCandidate(candidateId);
  if (!c?.lead_request_id) return null;
  const lr = getLeadRequest(c.lead_request_id);
  if (!lr) return null;
  let status = c.status === 'callback' && !c.state?.done ? 'no_answer' : leadOutcome(c.state);
  const tries = lr.tries + 1;
  if (status === 'no_answer' && tries < 3) status = 'calling';
  db.prepare('UPDATE lead_requests SET status = ?, tries = ?, updated_at = ? WHERE id = ?').run(status, tries, now, lr.id);
  if (status === 'accepted' && lr.network) logBilling(lr.agency_id, 'lead_unlocked', lr.id, 0, now);
  return getLeadRequest(lr.id);
}

/**
 * The availability call about a lead ended (server/engine/confirm.js, kind 'lead'). Updates the
 * lead request, the worker (availability and last-checked date) and the job's candidate together.
 *   confirmed      -> lead accepted (number unlocks), worker available, candidate in Needs review
 *   available      -> lead declined (not this job), worker still available
 *   not_available  -> lead declined, worker not looking (back only when they call for work)
 *   anything else  -> no answer: try again (up to 3 tries), then the lead shows "No answer"
 */
export function applyLeadAvailability(leadRequestId, outcome, { join = null, now = Date.now() } = {}) {
  const lr = getLeadRequest(leadRequestId);
  if (!lr) return null;
  const tries = lr.tries + 1;
  const status = { confirmed: 'accepted', available: 'declined', not_available: 'declined' }[outcome] || (tries < 3 ? 'calling' : 'no_answer');
  return tx(() => {
    db.prepare('UPDATE lead_requests SET status = ?, tries = ?, updated_at = ? WHERE id = ?').run(status, tries, now, lr.id);
    if (status === 'accepted' && lr.network) logBilling(lr.agency_id, 'lead_unlocked', lr.id, 0, now);
    const w = getWorker(lr.worker_id);
    if (w && w.status !== 'placed') {
      if (outcome === 'confirmed' || outcome === 'available') updateWorker(w.id, { availability: { status: 'available', at: now }, last_active_at: now, ...(join ? { join_key: join } : {}) });
      if (outcome === 'not_available') updateWorker(w.id, { availability: { status: 'not_available', at: now }, status: 'not_looking' });
    }
    const job = store.getJob(lr.job_id);
    const fit = w && job ? profileFit(w, job).pct : null;
    const cStatus = { accepted: 'review', declined: 'not_fit', no_answer: 'callback' }[status] || 'calling';
    store.updateCandidate(lr.candidate_id, { status: cStatus, ...(fit !== null ? { fit_pct: fit } : {}), ...(outcome === 'human' ? { human_callback: 1 } : {}) });
    return getLeadRequest(lr.id);
  });
}

/** The worker's number, only after they said yes to this job on the Kaamyab call. */
export function revealContact(agencyId, leadRequestId) {
  const lr = getLeadRequest(leadRequestId);
  if (!lr || lr.agency_id !== agencyId) throw httpError(404, 'Lead not found');
  if (lr.status !== 'accepted') throw httpError(403, 'The number unlocks when the worker says yes on the call');
  const w = getWorker(lr.worker_id);
  return { phone: w.phone, name: w.name, candidateId: lr.candidate_id };
}

/** Why a lead's call did not go through, from the call's note (matches voice-line dialFailure). */
const dialReason = (note) => (/401|403|unauthori[sz]ed|forbidden/i.test(note) ? 'key' : /OUTBOUND_ALLOW/.test(note) ? 'not_allowed' : /not set up/i.test(note) ? 'not_set_up' : 'failed');

/** Where a lead's availability call is: { status: dialing|connected|failed|no_answer, reason, at } or null (not rung yet). */
function leadDial(lr, c) {
  const call = lr.candidate_id && db.prepare('SELECT status, mode, note, updated_at FROM confirm_calls WHERE candidate_id = ? ORDER BY created_at DESC LIMIT 1').get(lr.candidate_id);
  if (!call) return c?.phone_call ? { status: c.phone_call.status || null, reason: c.phone_call.reason || null, at: c.phone_call.at || null } : null;
  const at = call.updated_at;
  if (call.status === 'dialing') return { status: 'dialing', reason: null, at };
  if (call.status === 'on_call') return { status: 'connected', reason: null, at };
  if (call.status === 'no_answer') return { status: 'failed', reason: 'no_answer', at };
  if (call.status === 'queued' && /^Phone call not placed/.test(call.note || '')) return { status: 'failed', reason: dialReason(call.note), at };
  return null;
}

export function leadRequestsForJob(agencyId, jobId) {
  const rows = db.prepare('SELECT * FROM lead_requests WHERE agency_id = ? AND job_id = ? ORDER BY created_at DESC').all(agencyId, jobId).map(rowToLead);
  const job = store.getJob(jobId);
  return rows.map((lr) => {
    const w = getWorker(lr.worker_id);
    const c = lr.candidate_id ? store.getCandidate(lr.candidate_id) : null;
    const km = job ? distanceKm(AREA_BY_KEY[w?.area_key], AREA_BY_KEY[job.area_key]) : null;
    return {
      id: lr.id, status: lr.status, tries: lr.tries, network: lr.network, candidateId: lr.candidate_id,
      name: lr.status === 'accepted' ? w?.name : maskedName(w?.name),
      area: areaName(w?.area_key, reqLang()), km,
      phone: lr.status === 'accepted' ? w?.phone : null,
      fit: c?.fit_pct ?? null, intent: c?.intent_pct ?? null, at: lr.updated_at,
      charged: lr.status === 'accepted' && lr.network,
      checked: w?.availability || null,
      // The phone side of a call still running: ringing, on the call, or why it did not go through.
      dial: lr.status === 'calling' ? leadDial(lr, c) : null,
    };
  });
}

// ------------------------------------------------------------------ placements

/** The agency marks a candidate as joined. Worker becomes `placed` in the same transaction. */
export function markJoined(agencyId, candidateId, now = Date.now()) {
  const c = store.getCandidate(candidateId);
  if (!c) throw httpError(404, 'Candidate not found');
  const jobId = c.rematch_job_id || c.job_id;
  const job = store.getJob(jobId);
  if ((job?.agency_id || 'quickstaff') !== agencyId) throw httpError(404, 'Candidate not found');
  let w = c.worker_id ? getWorker(c.worker_id) : workerByPhone(c.phone);
  if (!w) w = recordWorker(candidateId, now);
  const lr = c.lead_request_id ? getLeadRequest(c.lead_request_id) : null;
  const id = `pl-${randomUUID().slice(0, 8)}`;
  tx(() => {
    db.prepare("UPDATE placements SET status = 'left', left_at = ?, note = 'Joined another job' WHERE worker_id = ? AND status = 'working'").run(now, w.id);
    db.prepare('INSERT INTO placements (id, worker_id, candidate_id, job_id, agency_id, source, referred_by, lead_request_id, status, joined_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, w.id, candidateId, jobId, agencyId, c.channel || 'app', c.referred_by || null, lr?.id || null, 'working', now);
    updateWorker(w.id, { status: 'placed' });
    store.updateCandidate(candidateId, { decision: 'joined', decision_reason: null });
    logBilling(agencyId, 'hire', id, 0, now);
    if (lr?.network) logBilling(agencyId, 'lead_joined', id, 0, now);
  });
  return getPlacement(id);
}

export const getPlacement = (id) => db.prepare('SELECT * FROM placements WHERE id = ?').get(id) || null;

/** Day-7 state of a placement (pure; unit-tested): 'working' | 'left' | 'due' | 'upcoming'. */
export function day7State(p, now = Date.now()) {
  if (p.day7_status) return p.day7_status;
  if (p.status === 'left') return 'left';
  return now - p.joined_at >= 7 * DAY ? 'due' : 'upcoming';
}

/** Result of a day-7 check-in call (or the agency's own check). Left -> available again. */
export function recordCheckIn(agencyId, placementId, { stillWorking, issue = null }, now = Date.now()) {
  const p = getPlacement(placementId);
  if (!p || p.agency_id !== agencyId) throw httpError(404, 'Placement not found');
  tx(() => {
    if (stillWorking) {
      db.prepare("UPDATE placements SET day7_status = 'working', day7_at = ?, note = ? WHERE id = ?").run(now, issue, placementId);
      if (p.referred_by) logBilling(agencyId, 'referral_bonus_due', placementId, 500, now);
      if (p.lead_request_id) logBilling(agencyId, 'network_fee_due', placementId, 1500, now);
    } else {
      db.prepare("UPDATE placements SET day7_status = 'left', day7_at = ?, status = 'left', left_at = ?, note = ? WHERE id = ?").run(now, now, issue, placementId);
      updateWorker(p.worker_id, { status: 'available', last_active_at: now });
    }
  });
  return getPlacement(placementId);
}

export function placementsView(agencyId, now = Date.now()) {
  const rows = db.prepare('SELECT * FROM placements WHERE agency_id = ? ORDER BY joined_at DESC').all(agencyId);
  const list = rows.map((p) => {
    const w = getWorker(p.worker_id);
    const job = store.getJob(p.job_id);
    const ref = p.referred_by ? getWorker(p.referred_by) : null;
    const state = day7State(p, now);
    return {
      id: p.id, worker: w?.name || 'Worker', job: job ? { id: job.id, number: job.number, label: `${roleName(job.role_key, reqLang())} · ${areaName(job.area_key, reqLang())}`, client: job.client } : null,
      joinedAt: p.joined_at, source: p.source, referrer: ref ? maskedName(ref.name) : null, lead: !!p.lead_request_id || p.source === 'network',
      day7: state, day7At: p.day7_at, leftAt: p.left_at, note: p.note,
      bonus: p.referred_by && state === 'working' ? 500 : 0,
      dueOn: p.joined_at + 7 * DAY,
    };
  });
  const recent = list.filter((p) => now - p.joinedAt <= 30 * DAY);
  const day7Done = recent.filter((p) => ['working', 'left'].includes(p.day7));
  return {
    workingNow: db.prepare("SELECT COUNT(*) n FROM workers WHERE status = 'placed'").get().n,
    day7Rate: day7Done.length ? Math.round((day7Done.filter((p) => p.day7 === 'working').length / day7Done.length) * 100) : null,
    day7Of: [day7Done.filter((p) => p.day7 === 'working').length, day7Done.length],
    fromNetwork: recent.filter((p) => p.lead).length,
    bonusesDue: list.reduce((n, p) => n + p.bonus, 0),
    list,
  };
}

export function billingSummary(agencyId) {
  const agency = getAgency(agencyId);
  const count = (kind) => db.prepare('SELECT COUNT(*) n FROM billing_events WHERE agency_id = ? AND kind = ?').get(agencyId, kind).n;
  const pack = agency?.lead_pack || { size: 200, price: 1000 };
  return { leadPack: { size: pack.size, price: pack.price, used: count('lead_unlocked') }, requests: count('lead_request'), hires: count('hire'), networkJoins: count('lead_joined') };
}
