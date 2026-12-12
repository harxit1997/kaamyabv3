// Shops and small businesses (a new cafe, a salon, a kirana store) that need people now and then.
// A shop is an agency row with kind 'shop': it signs in with its mobile number, sees Kaamyab leads
// and Plans, and asks Kaamyab to call workers without posting a job.
//
// The call still needs terms to read out (the agent may promise only what is in the job record),
// so each call request carries the pay, timing and start: that becomes a private job of the shop,
// used for its calls and never listed for workers, on the hiring line or by job link.
//
// Billing is the same as calling the Kaamyab network: 1 contact per worker called, ₹499 per yes
// (server/billing.js). Every worker is from the network for a shop.

import { randomUUID } from 'node:crypto';
import * as net from './network.js';
import * as billing from './billing.js';
import { AREA_BY_KEY } from './engine/areas.js';
import { DAY_KEYS, ROLES, roleName } from './engine/i18n.js';
import { createJob, httpError, jobSummary } from './service.js';
import * as store from './db.js';
import { callForLead } from './confirm-calls.js';
import { reqLang } from './admin-lang.js';
import { addDemoWorker, demoPhone, ALL_ROLES } from './seed.js';

export const NEEDED = {
  today: { en: 'Needed from today', hi: 'आज से चाहिए', mr: 'आजपासून हवे' },
  thisweek: { en: 'Needed this week', hi: 'इसी हफ़्ते चाहिए', mr: 'याच आठवड्यात हवे' },
  nextweek: { en: 'Needed next week', hi: 'अगले हफ़्ते चाहिए', mr: 'पुढच्या आठवड्यात हवे' },
};

export const isShop = (a) => a?.kind === 'shop';

export function shopByPhone(phone) {
  return net.listAgencies().find((a) => isShop(a) && a.mobile === phone) || null;
}

/** A new shop, the first time a mobile number signs in. */
export function createShop({ phone, name, areaKey, owner = null }, now = Date.now()) {
  const clean = String(name || '').trim().slice(0, 60);
  if (!clean) throw httpError(400, 'shop_name_required');
  if (!AREA_BY_KEY[areaKey]) throw httpError(400, 'area_required');
  if (shopByPhone(phone)) throw httpError(409, 'This number already has a shop');
  const id = `shop-${randomUUID().slice(0, 8)}`;
  net.insertAgency({ id, slug: id, name: clean, city: 'Pune', hiring_number: '', recruiter: String(owner || '').trim().slice(0, 60) || null, mobile: phone, data: { kind: 'shop', area_key: areaKey, languages: ['mr', 'hi', 'en'] } }, now);
  return net.getAgency(id);
}

export const publicShop = (a) => (a ? { id: a.id, name: a.name, mobile: a.mobile, areaKey: a.area_key, owner: a.recruiter || null } : null);

/** Times to come and meet the shop: 11 am on the next three days (India time). */
export function visitSlots(now = Date.now()) {
  const ist = new Date(now + 5.5 * 3600000);
  return [1, 2, 3].map((n) => `${DAY_KEYS[(ist.getUTCDay() + 6 + n) % 7]} 11:00`);
}

const clock = (v, d) => (/^\d{2}:\d{2}$/.test(String(v || '')) ? String(v) : d);

/** The shop's terms for one kind of work, checked and filled in from the role. */
export function cleanRequest(r, shop) {
  const role = ROLES[r?.role_key];
  if (!role || r.role_key.startsWith('_')) throw httpError(400, 'Unknown role');
  const pay = Math.round(Number(r.pay));
  if (!Number.isFinite(pay) || pay <= 0) throw httpError(400, 'Say the pay');
  const start = clock(r.shift_start, role.defaults.shift_start);
  const end = clock(r.shift_end, role.defaults.shift_end);
  const h = Number(start.slice(0, 2));
  return {
    role_key: r.role_key, pay, pay_unit: r.pay_unit === 'day' ? 'day' : 'month',
    shift_start: start, shift_end: end, shift_type: h >= 18 || h < 5 ? 'night' : 'day',
    needed: NEEDED[r.needed] ? r.needed : 'thisweek', area_key: shop.area_key,
  };
}

/** The shop's private job for these terms: the same terms reuse the same job. */
export function jobForRequest(shop, req) {
  const same = net.agencyOpenPrivateJobs(shop.id).find((j) => j.role_key === req.role_key && j.pay === req.pay && j.pay_unit === req.pay_unit
    && j.shift_start === req.shift_start && j.shift_end === req.shift_end && j.needed === req.needed);
  if (same) return same;
  const job = createJob({
    role_key: req.role_key, area_key: req.area_key, pay: req.pay, pay_unit: req.pay_unit,
    shift_type: req.shift_type, shift_start: req.shift_start, shift_end: req.shift_end,
    languages: ['mr', 'hi', 'en'], agency_id: shop.id, client: shop.name, address: shop.name,
    notes: NEEDED[req.needed], openings: 1, private: true, needed: req.needed, slots: visitSlots(),
    interview_at: shop.name,
  });
  return job;
}

/**
 * The shop asks Kaamyab to call workers. `groups` is one entry per kind of work:
 * { role_key, pay, pay_unit, shift_start, shift_end, workerIds }; `needed` is shared.
 * Checks contacts for the whole request first, so it is all called or none is.
 */
export function shopCalls(shopId, { needed, groups } = {}, now = Date.now()) {
  const shop = net.getAgency(shopId);
  if (!isShop(shop)) throw httpError(404, 'Shop not found');
  const list = (Array.isArray(groups) ? groups : []).map((g) => ({ req: cleanRequest({ ...g, needed }, shop), ids: [...new Set((g.workerIds || []).map(String))] })).filter((g) => g.ids.length);
  if (!list.length) throw httpError(400, 'Pick at least one worker');
  // Every new worker from the network needs a contact; check all of them before calling anyone.
  const called = new Set(net.billingEvents(shopId, 'contact_used').map((e) => e.ref.split(':')[1]));
  let need = 0;
  for (const g of list) {
    for (const id of g.ids) {
      const w = net.getWorker(id);
      if (w && (w.first_agency_id || 'quickstaff') !== shopId && !called.has(id)) need += 1;
    }
  }
  const { left } = billing.contactsView(shopId, now);
  if (need > left) {
    throw Object.assign(httpError(402, left ? `You picked ${need} workers and have ${left} contacts left. Buy more contacts on the Plans page.` : 'Buy a contacts plan on the Plans page to call workers.'), { code: 'contacts' });
  }
  let requested = 0;
  const made = [];
  for (const g of list) {
    const job = jobForRequest(shop, g.req);
    const r = billing.callLeads(shopId, job.id, g.ids, now, { any: true });
    requested += r.length;
    made.push(...r);
  }
  return { requested, skipped: list.reduce((n, g) => n + g.ids.length, 0) - requested, made };
}

/** The terms the shop used last for each kind of work, to fill in the next request. */
export function lastTerms(shopId) {
  const out = {};
  for (const j of net.agencyOpenPrivateJobs(shopId)) {
    out[j.role_key] = { pay: j.pay, pay_unit: j.pay_unit, shift_start: j.shift_start, shift_end: j.shift_end, needed: j.needed || 'thisweek' };
  }
  return out;
}

/** Kaamyab leads for a shop: both kinds of work, with contacts and last terms. */
export function shopLeads(shopId, kind = 'all') {
  return { ...net.tradeLeads(shopId, { kind, shop: true }), contacts: billing.contactsView(shopId), lastTerms: lastTerms(shopId) };
}

// ------------------------------------------------------------------ call results

const PER = { month: { en: 'a month', hi: 'महीना', mr: 'महिना' }, day: { en: 'a day', hi: 'रोज़', mr: 'रोज' } };
const FROM = { today: { en: 'Today', hi: 'आज से', mr: 'आजपासून' }, thisweek: { en: 'This week', hi: 'इसी हफ़्ते', mr: 'याच आठवड्यात' }, nextweek: { en: 'Next week', hi: 'अगले हफ़्ते', mr: 'पुढच्या आठवड्यात' } };

/** What Kaamyab offered on the call, from the shop's request (its private job), in the screen's language. */
function offerOf(job, lang) {
  if (!job) return null;
  const s = jobSummary(job, lang);
  const per = PER[job.pay_unit === 'day' ? 'day' : 'month'];
  return { role: s.role, area: s.area, shift: s.shift, pay: `₹${Number(job.pay).toLocaleString('en-IN')} ${per[lang] || per.en}`, needed: FROM[job.needed]?.[lang] || FROM[job.needed]?.en || null };
}

/**
 * Call results: every worker Kaamyab called for the shop, newest first, with what was offered and how
 * the call went. Name and number stay masked until the worker says yes (net.leadRequestsForJob).
 */
export function callResults(shopId) {
  const lang = reqLang();
  const jobs = store.listJobs().filter((j) => j.agency_id === shopId && j.private);
  const calls = jobs.flatMap((j) => net.leadRequestsForJob(shopId, j.id).map((l) => ({ ...l, jobId: j.id, offer: offerOf(j, lang) })));
  calls.sort((a, b) => b.at - a.at);
  return { calls };
}

/** One call in full: the worker, what was offered, the outcome, and Kaamyab's call line by line. */
export function callResult(shopId, leadRequestId) {
  const lr = net.getLeadRequest(leadRequestId);
  if (!lr || lr.agency_id !== shopId) throw httpError(404, 'Call not found');
  const lang = reqLang();
  const row = net.leadRequestsForJob(shopId, lr.job_id).find((x) => x.id === lr.id);
  const w = net.getWorker(lr.worker_id);
  const call = callForLead(lr);
  return {
    ...row, jobId: lr.job_id, requestedAt: lr.created_at, offer: offerOf(store.getJob(lr.job_id), lang),
    worker: w ? { roles: (w.roles || []).map((r) => roleName(r, lang)), experience: w.experience_years ?? null, expectedPay: w.expected_pay ?? null, lastActive: w.last_active_at || null } : null,
    call: call ? {
      status: call.status, mode: call.mode, tries: call.tries || 0, note: call.note || null, duration: call.duration || 0, at: call.updated_at,
      result: call.result || null,
      transcript: (call.transcript || []).map((l) => ({ who: l.who === 'worker' ? 'worker' : 'agent', text: l.text || '', en: l.en || null })),
    } : null,
  };
}

// ------------------------------------------------------------------ demo reset

/**
 * Demo only (DEMO_WORKER_PHONE set): puts the presenter's own worker back on the shop's Kaamyab leads,
 * open to every kind of work and not called yet, so the shop flow can be shown again. The shop's
 * requests that called them are closed: their call results stay, and everyone on them can be called again.
 */
export function resetDemoWorker(shopId, now = Date.now()) {
  const shop = net.getAgency(shopId);
  if (!isShop(shop)) throw httpError(404, 'Shop not found');
  const phone = demoPhone();
  if (!phone) throw httpError(404, 'No demo worker is set up');
  addDemoWorker(now);
  const w = net.workerByPhone(phone);
  if (!w) throw httpError(404, 'No demo worker is set up');
  net.updateWorker(w.id, { status: 'available', consent: true, consent_at: now, last_active_at: now, availability: null, roles: ALL_ROLES(), join_key: 'today' });
  const jobIds = store.db.prepare('SELECT DISTINCT job_id FROM lead_requests WHERE agency_id = ? AND worker_id = ?').all(shopId, w.id).map((r) => r.job_id);
  let closed = 0;
  for (const id of jobIds) {
    const j = store.getJob(id);
    if (j?.private && j.agency_id === shopId && j.status === 'open') { store.setJobStatus(id, 'closed'); closed += 1; }
  }
  return { name: w.name, closed };
}

export const demoWorkerName = () => (demoPhone() ? process.env.DEMO_WORKER_NAME || 'Demo worker' : null);

/** The shop's Plans page: contacts, and what this period's yeses cost. */
export function shopPlan(shopId, now = Date.now()) {
  const c = billing.contactsView(shopId, now);
  const monthAgo = now - billing.CONTACT_DAYS * billing.DAY;
  const yes = net.billingEvents(shopId, 'lead_unlocked').filter((e) => e.at >= monthAgo).length;
  return { contacts: c, yes: { count: yes, fee: billing.YES_FEE, total: yes * billing.YES_FEE, days: billing.CONTACT_DAYS }, demoWorker: demoWorkerName() };
}
