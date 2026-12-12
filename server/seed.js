// Seeds the database on first start (everything here is labelled "Demo data" in the UI):
//  - QuickStaff (Pune) with its hiring line, and SecurServe, a second agency on the Kaamyab network.
//  - QuickStaff jobs 208-213 (older; 16 registered workers whose screening calls are played through the
//    real interview engine) and 214-217 (the v3 jobs on the screens).
//  - Calls to QuickStaff's hiring line, also played through the engine (language, job pick, terms...).
//  - Worker profiles in the network, recent joiners (placements) and network-lead requests for job 214.
//  - Aggregate call counts by hour and by source for the charts (not call records).

import * as store from './db.js';
import * as net from './network.js';
import { JOBS, CANDIDATES } from './seed-data.js';
import { AGENCIES, V3_JOBS, LINE_CALLS, MORE_CALLS, POOL_WORKERS, PLACEMENTS, LINE_STATS, DEMO_SHOP, SHOP_CALLED } from './seed-v3.js';
import * as confirmCalls from './confirm-calls.js';
import * as billing from './billing.js';
import { ROLES } from './engine/i18n.js';
import { createShop, shopCalls } from './shop.js';
import { answerCall, applyToJob, startLineCall, submitTurn } from './service.js';

const YES = { hi: ['हाँ जी।', 'Yes.'], mr: ['हो.', 'Yes.'], en: ['Yes.', 'Yes.'] };
const KM = { hi: ['दस किलोमीटर तक।', 'Up to ten kilometres.'], mr: ['दहा किलोमीटरपर्यंत.', 'Up to ten kilometres.'], en: ['About ten kilometres.', 'About ten kilometres.'] };
const V3_STEPS = new Set(['other_roles', 'travel', 'terms', 'pool']);
/** The answer a seeded candidate gives to a v3 step (c.v3 overrides the default yes). */
export function autoAnswer(step, c) {
  if (!V3_STEPS.has(step)) return null;
  if (c.v3?.[step]) return c.v3[step];
  return step === 'travel' ? KM[c.lang] : YES[c.lang];
}

const OLD_CLIENTS = { 'picker-hadapsar': 'FreshCart dark store', 'packer-kharadi': 'ShipFast fulfilment', 'guard-vimannagar': 'Phoenix Tower', 'picker-wakad': 'FreshCart dark store', 'rider-kothrud': 'QuickBite delivery hub', 'hk-hinjewadi': 'Tech park Phase 1' };
const KEEP_OPEN = new Set(['picker-hadapsar']);
const H = 3600000;
const D = 24 * H;

// Seeded call times are fixed India clock times, so the office-hours chart looks the same whatever time
// the seed runs. The seed's "now" is the last 6:30 pm IST; relative times count back from there.
const IST = 5.5 * H;
export function seedAnchor(real = Date.now()) {
  const day = Math.floor((real + IST) / D) * D - IST; // IST midnight today
  const a = day + 18.5 * H;
  return a <= real ? a : a - D;
}
/** [daysAgo, 'HH:MM'] in India time, counted from the anchor's day. */
const atIST = (anchor, [daysAgo, hhmm]) => {
  const [h, m] = hhmm.split(':').map(Number);
  const t = Math.floor((anchor + IST) / D) * D - IST - daysAgo * D + h * H + m * 60000;
  return t <= anchor ? t : t - D;
};

/** Plays one call's scripted answers through the engine. `auto` answers the v3 steps for old scripts. */
// Where seeded direct callers say they got the number, by kind of work, so the channel analytics read true to life.
const HEARD_SAY = {
  whatsapp: { hi: ['WhatsApp ग्रुप पर', 'On a WhatsApp group'], mr: ['WhatsApp ग्रुपवर', 'On a WhatsApp group'], en: ['WhatsApp group', 'WhatsApp group'] },
  poster: { hi: ['गेट पर पोस्टर देखा', 'Saw a poster at the gate'], mr: ['गेटवर पोस्टर पाहिलं', 'Saw a poster at the gate'], en: ['a poster', 'a poster'] },
  friend: { hi: ['दोस्त ने बताया', 'A friend told me'], mr: ['मित्राने सांगितलं', 'A friend told me'], en: ['a friend told me', 'a friend told me'] },
};
const HEARD_BY_ROLE = { security_guard: ['whatsapp', 'whatsapp', 'friend'], picker: ['poster', 'poster', 'friend'], packer: ['poster', 'friend'], housekeeping: ['friend', 'friend', 'whatsapp'], waiter: ['friend', 'whatsapp'], banquet_server: ['whatsapp', 'friend'] };
let heardTurn = 0;
function heardLine(c) {
  const job = c.state?.jobId ? store.getJob(c.state.jobId) : null;
  const list = HEARD_BY_ROLE[job?.role_key] || ['friend', 'whatsapp', 'poster'];
  const key = list[heardTurn++ % list.length];
  return HEARD_SAY[key][c.state?.lang] || HEARD_SAY[key].en;
}

async function play(id, script, startAt, { auto = null } = {}) {
  let t = startAt + 14000; // the greeting takes ~14 s
  const queue = [...script];
  for (let guard = 0; guard < 80; guard++) {
    const cand = store.getCandidate(id);
    const step = cand.state?.step;
    // "Where did you get this number?" (direct calls only): answered here, so no script needs it.
    const line = step === 'heard' ? heardLine(cand) : (auto && autoAnswer(step, auto)) || queue.shift();
    if (!line) break;
    const input = Array.isArray(line) ? { text: line[0], text_en: line[1], confidence: 0.9, at: t } : { ...line, at: t };
    t += input.silence ? 6500 : 3000 + Math.min(9000, (input.text?.length || 10) * 90);
    const view = await submitTurn(id, input, { now: t });
    const spoken = (view.newMessages || []).reduce((n, m) => n + m.text.length, 0);
    t += 1500 + spoken * 70;
    if (view.done) break;
  }
  return t;
}

/**
 * Demo data added after a database was first seeded (skilled-trade workers, the short-term wedding job).
 * Runs on every start, only on the demo database (agency "quickstaff" exists), and only adds what is
 * missing: an existing worker or job is never changed.
 */
/**
 * A network worker with the presenter's own number, for the live outbound call on stage. The number
 * comes from the environment (DEMO_WORKER_PHONE) and is never written in the repo. Added on any start
 * of the demo database once the variable is set; an existing worker with that number is left alone.
 */
export const demoPhone = () => {
  const d = String(process.env.DEMO_WORKER_PHONE || '').replace(/\D/g, '').slice(-10);
  return d.length === 10 ? d : null;
};
/** Every kind of work a worker can be called about: the demo worker is open to all of them. */
export const ALL_ROLES = () => Object.keys(ROLES).filter((k) => !k.startsWith('_') && !ROLES[k].hidden);

export function addDemoWorker(now = Date.now()) {
  const phone = demoPhone();
  if (!phone || !net.getAgency('quickstaff') || net.workerByPhone(phone)) return false;
  net.insertWorker({ name: process.env.DEMO_WORKER_NAME || 'Rahul Shinde', phone, lang: 'hi', area_key: 'koregaonpark', roles: ALL_ROLES(), experience_years: 3, age: 26, aadhaar: 1, night_ok: 1, expected_pay: 15000, join_key: 'today', travel_km: 8, consent: 1, status: 'available', intent_pct: 83, intent: 'Open to any work, can join today', last_active_at: now - 2 * D, first_agency_id: 'securserve', consent_at: now - 2 * D, source: 'inbound_call' }, now - 3 * D);
  return true;
}

export function topUpDemo({ quiet = false } = {}) {
  if (!net.getAgency('quickstaff')) return 0;
  let added = 0;
  const now = Date.now();
  for (const w of POOL_WORKERS.filter((x) => x.trade_info || x.topup)) {
    if (net.workerByPhone(w.phone)) continue;
    const { daysAgo, first, topup, ...row } = w;
    const at = now - daysAgo * D;
    net.insertWorker({ ...row, last_active_at: at, first_agency_id: first, consent_at: row.consent ? at : null }, at - D);
    added++;
  }
  const numbers = new Set(store.listJobs().map((j) => j.number));
  for (const job of V3_JOBS.filter((j) => j.duration && j.duration !== 'permanent')) {
    if (store.getJob(job.id) || numbers.has(job.number)) continue;
    store.insertJob(job, now - D);
    added++;
  }
  if (addDemoWorker(now)) added++;
  if (added && !quiet) console.log(`Added ${added} demo records (skilled trades, short-term job).`);
  return added;
}

export async function seedIfEmpty({ quiet = false } = {}) {
  if (store.jobCount() > 0) return false;
  const now = seedAnchor();
  for (const a of AGENCIES) net.insertAgency(a, now - 90 * D);
  JOBS.forEach((job, i) => store.insertJob({ ...job, number: String(208 + i), agency_id: 'quickstaff', client: OLD_CLIENTS[job.id] }, now - (20 - i) * D));
  V3_JOBS.forEach((job, i) => store.insertJob(job, now - (7 - i) * D));

  // Worker profiles already in the network (they first called SecurServe or QuickStaff).
  for (const w of POOL_WORKERS) {
    const { daysAgo: _d, first, topup: _t, ...row } = w;
    net.insertWorker({ ...row, first_agency_id: first, consent_at: row.consent ? row.last_active_at : null }, row.last_active_at - D);
  }

  // Older applications from the worker app (jobs 208-213).
  for (const [i, c] of CANDIDATES.entries()) {
    const appliedAt = now - c.appliedMinsAgo * 60000 - 2 * D;
    const user = { id: `seed-${i + 1}`, name: c.name, phone: c.phone, lang: c.lang, created_at: appliedAt - D };
    store.insertUser(user);
    const id = applyToJob({ jobId: c.job, user, lang: c.lang }, appliedAt);
    store.updateCandidate(id, { agency_id: 'quickstaff', channel: 'app' });
    const calledAt = appliedAt + c.wait * 60000;
    if (c.noAnswer) {
      store.updateCandidate(id, {
        status: 'callback', note: c.noAnswer.note, retry_at: c.noAnswer.retry, called_at: calledAt, ended_at: calledAt,
        summary: 'Kaamyab will call again after her shift.',
      });
      continue;
    }
    answerCall(id, calledAt);
    await play(id, c.script, calledAt, { auto: c });
    if (c.retry) store.updateCandidate(id, { retry_at: c.retry });
  }
  for (const j of JOBS) if (!KEEP_OPEN.has(j.id)) store.setJobStatus(j.id, 'closed');

  // Calls to the hiring line (no job number needed; the call picks the job).
  for (const c of LINE_CALLS) {
    const at = now - c.hoursAgo * H;
    const ref = c.referrer ? net.workerByPhone(c.referrer)?.referral_code : null;
    const id = startLineCall({ agencyId: 'quickstaff', lang: c.lang, phone: c.phone, channel: c.channel, ref }, at - 2000);
    answerCall(id, at);
    await play(id, c.script, at);
  }

  // More hiring-line calls across all of QuickStaff's jobs, at fixed India clock times.
  for (const c of MORE_CALLS) {
    const at = atIST(now, c.at);
    const id = startLineCall({ agencyId: 'quickstaff', lang: c.lang, phone: c.phone, channel: c.channel }, at - 2000);
    answerCall(id, at);
    await play(id, c.script, at);
  }

  // QuickStaff is on the Growth pack (chosen 10 days ago), not a used-up trial.
  billing.choosePack('quickstaff', 'growth', now - 10 * D);

  // The demo shop, with a contacts plan already bought so the demo never stops at "Buy contacts".
  const shop = createShop(DEMO_SHOP, now - 5 * D);
  billing.buyContacts(shop.id, Object.keys(billing.CONTACT_PLANS)[1], now - 5 * D);
  // Its first request: three waiters called yesterday (one yes, one wants other work, one has found work).
  const calledIds = SHOP_CALLED.map((x) => net.workerByPhone(x.phone)?.id).filter(Boolean);
  const asked = shopCalls(shop.id, { needed: 'thisweek', groups: [{ role_key: 'waiter', pay: 14000, pay_unit: 'month', shift_start: '10:00', shift_end: '19:00', workerIds: calledIds }] }, now - 26 * H);
  for (const lr of asked.made) {
    const plan = SHOP_CALLED.find((x) => net.getWorker(lr.worker_id)?.phone === x.phone);
    const at = now - (24 - SHOP_CALLED.indexOf(plan)) * H;
    const call = confirmCalls.createLeadCall(shop.id, lr.id, { now: at });
    confirmCalls.startCall(call.id, { now: at });
    let t = at + 12000;
    for (const [said] of plan.answers) {
      if (confirmCalls.turn(call.id, { text: said, confidence: 0.9 }, t += 9000).done) break;
    }
  }

  addDemoWorker(now);

  // Recent joiners, with their day-7 check-ins.
  for (const p of PLACEMENTS) {
    let w = net.workerByPhone(p.phone);
    if (!w) w = net.insertWorker({ phone: p.phone, name: p.name, lang: p.lang, area_key: p.area_key, roles: [store.getJob(p.job).role_key], consent: true, status: 'available', last_active_at: now - p.joinedDaysAgo * D, first_agency_id: p.firstAgency || 'quickstaff', source: p.source }, now - (p.joinedDaysAgo + 3) * D);
    const joinedAt = now - p.joinedDaysAgo * D + 10 * H;
    const referrer = p.referrer ? net.workerByPhone(p.referrer) : null;
    const left = p.day7 === 'left';
    store.db.prepare('INSERT INTO placements (id, worker_id, candidate_id, job_id, agency_id, source, referred_by, lead_request_id, status, joined_at, day7_status, day7_at, left_at, note) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(`pl-seed-${p.phone.slice(-3)}`, w.id, p.job, 'quickstaff', p.source, referrer?.id || null, p.network ? 'seed' : null, left ? 'left' : 'working', joinedAt,
        p.day7, p.day7 ? joinedAt + 7 * D : null, left ? joinedAt + (p.leftOnDay || 4) * D : null, left ? `Left on day ${p.leftOnDay}` : null);
    net.updateWorker(w.id, { status: left ? 'available' : 'placed' });
    if (p.day7 === 'working' && referrer) net.logBilling('quickstaff', 'referral_bonus_due', `pl-seed-${p.phone.slice(-3)}`, 500, joinedAt + 7 * D);
    if (p.network) net.logBilling('quickstaff', 'lead_unlocked', `pl-seed-${p.phone.slice(-3)}`, 0, joinedAt - 2 * D);
  }

  // Network leads requested for job 214: Sandeep says yes on the call, Faiz says no, Arjun never answers.
  const want = ['9822041736', '9822041740', '9822041739'].map((ph) => net.workerByPhone(ph)?.id).filter(Boolean);
  const leads = net.requestLeads('quickstaff', 'job-214', want, now - 30 * H);
  for (const lr of leads) {
    const w = net.getWorker(lr.worker_id);
    const at = now - 26 * H;
    if (w.phone === '9822041736') {
      answerCall(lr.candidate_id, at);
      await play(lr.candidate_id, [['हो, हवी आहे', 'Yes, I want it'], ['हिंजवडी', 'Hinjewadi'], ['हो चालेल', 'Yes, fine'], ['हो आहे', 'Yes, I have it'], ['एकतीस', 'Thirty-one'], ['हो बरोबर', 'Yes, correct'],
        ['तीन वर्षं सोसायटीत गार्ड', 'Three years as a society guard'], ['सोळा हजार', 'Sixteen thousand'], ['उद्यापासून', 'From tomorrow'],
        ['नाही, फक्त गार्ड', 'No, only guard work'], ['नाही', 'No'], ['हो', 'Yes'], ['हो', 'Yes'], ['हो', 'Yes']], at);
    } else if (w.phone === '9822041740') {
      answerCall(lr.candidate_id, at);
      await play(lr.candidate_id, [['नहीं, अभी नहीं चाहिए', "No, I don't want it now"]], at);
    } else {
      store.updateCandidate(lr.candidate_id, { status: 'callback', note: 'No answer (3 tries in 48 hours)', called_at: at, ended_at: at, summary: 'Did not answer.' });
      store.db.prepare("UPDATE lead_requests SET status = 'no_answer', tries = 3, updated_at = ? WHERE id = ?").run(at, lr.id);
    }
  }

  // Aggregate demo counts for the charts.
  const insertStat = store.db.prepare('INSERT INTO line_stats (agency_id, job_id, day, hour, channel, calls, finished, shortlisted, joined) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  LINE_STATS.hourly.forEach((n, hour) => {
    const calls = Math.round(n * 0.47);
    insertStat.run('quickstaff', null, 'today', hour, 'all', calls, Math.round(calls * 0.82), 0, 0);
  });
  for (const [jobId, chans] of Object.entries(LINE_STATS.byJob)) {
    for (const [channel, [calls, shortlisted, joined]] of Object.entries(chans)) insertStat.run('quickstaff', jobId, '7d', -1, channel, calls, Math.round(calls * 0.82), shortlisted, joined);
  }

  if (!quiet) console.log(`Seeded ${AGENCIES.length} agencies, ${JOBS.length + V3_JOBS.length} jobs, ${CANDIDATES.length + LINE_CALLS.length} calls and ${POOL_WORKERS.length} network workers (demo data).`);
  return true;
}
