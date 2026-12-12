// The agency's screens (v3): Today, New job (paste a listing), Get candidates, Candidates and
// scorecard, and the public job-link page for workers. Every number here is computed by code.

import * as store from './db.js';
import * as net from './network.js';
import * as billing from './billing.js';
import { allJobs, candidateDetail, findJob, jobSummary, startLineCall, httpError } from './service.js';
import { AREAS, AREA_BY_KEY, areaName, distanceKm } from './engine/areas.js';
import { ROLES, roleName, shiftText, daysText, slotText } from './engine/i18n.js';
import { extractRoles } from './engine/extract.js';
import { reqLang } from './admin-lang.js';
import { tx, txStored, langName } from './admin-text.js';

const DAY = 86400000;
const SHORTLISTED = new Set(['fit', 'rematched']);
const label = (j) => (j ? `${roleName(j.role_key, reqLang())} · ${areaName(j.area_key, reqLang())}` : '');

export const agencyJobs = (agencyId) => allJobs().filter((j) => (j.agency_id || 'quickstaff') === agencyId);
const agencyCands = (agencyId) => {
  const ids = new Set(agencyJobs(agencyId).map((j) => j.id));
  return store.listCandidates().filter((c) => (c.agency_id || 'quickstaff') === agencyId || ids.has(c.job_id));
};
function requireJob(agencyId, jobId) {
  const j = findJob(jobId);
  if (!j || (j.agency_id || 'quickstaff') !== agencyId) throw httpError(404, 'Job not found');
  return j;
}

export function agencyInfo(agencyId) {
  const a = net.getAgency(agencyId);
  if (!a) throw httpError(404, 'Agency not found');
  return { id: a.id, slug: a.slug, name: a.name, city: a.city, hiringNumber: a.hiring_number, recruiter: a.recruiter, mobile: a.mobile, roles: a.roles || [], languages: a.languages || ['mr', 'hi', 'en'], leadPack: a.lead_pack || { size: 200, price: 1000 }, referralBonus: a.referral_bonus || 0 };
}

// Where a caller heard about the job: their own answer on the call ("Where did you get this number?").
// Every caller reaches us on the hiring line; Kaamyab's own calls to network workers are not a source.
const SOURCE_LABEL = {
  whatsapp: 'WhatsApp', poster: 'Poster or banner', friend: 'Friend or relative', portal: 'Job portal or app', facebook: 'Facebook or Instagram',
  newspaper: 'Newspaper', agency: 'Agency office', other: 'Somewhere else', unknown: 'Not known',
};
export function sourceOf(c) {
  if (c.channel === 'network' || c.channel === 'pool_invite') return null; // Kaamyab called them
  return c.state?.answers?.heard?.key || 'unknown';
}
const sourceLabel = (k) => tx(SOURCE_LABEL[k] || SOURCE_LABEL.other);

/**
 * The best places to share a job, by kind of work: for each role, where this agency's callers in the
 * last 90 days heard about the job, most first. Callers whose source is not known are left out.
 */
export function channelsByRole(agencyId, now = Date.now()) {
  const byRole = {};
  for (const j of agencyJobs(agencyId)) {
    for (const c of store.listCandidatesForJob(j.id)) {
      if (!c.called_at || now - c.applied_at > 90 * DAY) continue;
      const src = sourceOf(c);
      if (!src || src === 'unknown') continue;
      const r = (byRole[j.role_key] ||= { role: j.role_key, label: roleName(j.role_key, reqLang()), calls: 0, sources: {} });
      r.calls += 1;
      r.sources[src] = (r.sources[src] || 0) + 1;
    }
  }
  return Object.values(byRole)
    .map((r) => ({ ...r, sources: Object.entries(r.sources).sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ key, label: sourceLabel(key), calls: n, pct: Math.round((n / r.calls) * 100) })) }))
    .sort((a, b) => b.calls - a.calls);
}

/** Per job and source: calls, shortlisted and joined in the last 7 days, from real calls only, so the numbers match the job's applications. */
function sourcesFor(agencyId, jobId, now) {
  const out = {};
  const add = (k, calls, sl, joined) => {
    if (!k) return;
    out[k] ||= { key: k, label: sourceLabel(k), calls: 0, shortlisted: 0, joined: 0 };
    out[k].calls += calls; out[k].shortlisted += sl; out[k].joined += joined;
  };
  const placed = new Set(store.db.prepare('SELECT candidate_id FROM placements WHERE job_id = ?').all(jobId).map((r) => r.candidate_id));
  for (const c of store.listCandidatesForJob(jobId)) {
    if (now - c.applied_at > 7 * DAY || !c.called_at) continue;
    add(sourceOf(c), 1, SHORTLISTED.has(c.status) ? 1 : 0, placed.has(c.id) ? 1 : 0);
  }
  return Object.values(out).sort((a, b) => b.calls - a.calls);
}

// The agency works in India time; the server may run in UTC.
const IST = 5.5 * 3600 * 1000;
export const istHour = (ms) => new Date(ms + IST).getUTCHours();
export const istDayStart = (ms) => { const d = new Date(ms + IST); d.setUTCHours(0, 0, 0, 0); return d.getTime() - IST; };
const OFFICE = (h) => h >= 10 && h < 19;
const WEEKDAY = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/** When a booked slot ("wed 11:00") happens: the first such day and time after the call (pure). */
export function interviewAt(slot, bookedAt) {
  if (!slot || !bookedAt) return null;
  const [day, time] = String(slot).split(' ');
  const wd = WEEKDAY[day];
  if (wd === undefined) return null;
  const [hh, mm] = (time || '10:00').split(':').map(Number);
  const local = new Date(istDayStart(bookedAt) + IST); // midnight IST, as UTC fields
  for (let i = 0; i < 8; i++) {
    const d = new Date(local.getTime() + i * DAY);
    if (d.getUTCDay() !== wd) continue;
    const at = d.getTime() - IST + (hh * 60 + (mm || 0)) * 60000;
    if (at > bookedAt) return at;
  }
  return null;
}

const MUST_WHY = { distance: 'live too far', shift: 'cannot do the shift', aadhaar: 'have no Aadhaar', age: 'are outside the age range', dates: 'are not free on the dates', read: 'cannot read', police: 'refuse police verification' };
/** "5 of 8 callers live too far", in the admin's language. */
const warnText = (w) => (MUST_WHY[w.must] ? tx(`{failed} of {of} callers ${MUST_WHY[w.must]}`, w) : tx('{failed} of {of} callers failed {must}', w));

/** The agency's home screen. Real calls only: every number comes from this database. */
export function today(agencyId, now = Date.now()) {
  const agency = agencyInfo(agencyId);
  const day0 = istDayStart(now);
  const week = now - 7 * DAY;
  const prevWeek = now - 14 * DAY;
  const cands = agencyCands(agencyId);
  const jobs = agencyJobs(agencyId);
  const openJobs = jobs.filter((j) => j.status === 'open');
  const jobOf = (c) => findJob(c.rematch_job_id || c.job_id);
  const placements = store.db.prepare('SELECT * FROM placements WHERE agency_id = ?').all(agencyId);
  const placedIds = new Set(placements.map((p) => p.candidate_id));
  const inRange = (ms, a, b) => ms && ms >= a && ms < b;
  const shortlisted = (c) => SHORTLISTED.has(c.status) && !placedIds.has(c.id);

  // Calls answered, shortlisted, interviews and joiners: this week against the week before.
  const calls = cands.filter((c) => inRange(c.called_at, week, now + 1));
  const callsPrev = cands.filter((c) => inRange(c.called_at, prevWeek, week)).length;
  const after = calls.filter((c) => !OFFICE(istHour(c.called_at))).length;
  // Calls this week by hour of day (IST), for the 24-hour strip on Today.
  const byHour = Array(24).fill(0);
  for (const c of calls) byHour[istHour(c.called_at)]++;
  const sl = cands.filter((c) => SHORTLISTED.has(c.status) && inRange(c.ended_at || c.called_at, week, now + 1));
  const slPrev = cands.filter((c) => SHORTLISTED.has(c.status) && inRange(c.ended_at || c.called_at, prevWeek, week)).length;
  const finished = calls.filter((c) => c.state?.done).length;

  // Interviews booked from now on (not yet joined or turned down).
  const interviews = cands
    .filter((c) => shortlisted(c) && c.slot && c.decision !== 'not_fit')
    .map((c) => ({ c, at: interviewAt(c.slot, c.ended_at || c.called_at) }))
    .filter((x) => x.at && x.at >= day0)
    .sort((a, b) => a.at - b.at)
    .map(({ c, at }) => {
      const j = jobOf(c);
      return { candidateId: c.id, name: c.name, phone: c.phone || null, jobId: j?.id || null, number: j?.number || null, job: label(j), at, today: at < day0 + DAY, confirmed: c.decision === 'confirmed' };
    });
  const upcomingWeek = interviews.filter((i) => i.at < day0 + 7 * DAY);

  const joinedWeek = placements.filter((p) => inRange(p.joined_at, week, now + 1)).length;
  const openings = openJobs.reduce((n, j) => n + (Number(j.openings) || 0), 0);
  const filled = (jobId) => placements.filter((p) => p.job_id === jobId && p.status === 'working').length;
  const filledAll = openJobs.reduce((n, j) => n + filled(j.id), 0);

  // Open jobs: progress against openings, and a warning when callers keep failing a must-have.
  const jobRows = openJobs.map((j) => {
    const mine = cands.filter((c) => (c.rematch_job_id || c.job_id) === j.id);
    const w = billing.fitWarning(mine);
    const last = mine.reduce((m, c) => Math.max(m, c.called_at || 0), 0);
    return {
      id: j.id, number: j.number, label: label(j), client: j.client || '',
      openings: Number(j.openings) || 0, filled: filled(j.id),
      calls: mine.filter((c) => inRange(c.called_at, week, now + 1)).length,
      shortlisted: mine.filter(shortlisted).length,
      interviews: interviews.filter((i) => i.jobId === j.id).length,
      lastCall: last || null,
      warning: w ? warnText(w) : null,
    };
  }).sort((a, b) => (b.openings - b.filled) - (a.openings - a.filled));

  // Needs you: only what a person at the agency must do, most urgent first. Rules:
  //  1. A caller asked to talk to a person (human_callback), until the recruiter records a decision.
  //  2. A call the engine could not decide (status review), until a decision. Not for workers who came
  //     from a Kaamyab call (rule 3 covers them).
  //  3. Network workers who said yes to a job on a Kaamyab call, until the recruiter decides on them.
  //  4. A job where fewer than 1 in 3 callers pass, naming the must-have they fail most.
  // Not here: shortlisted callers (they booked a slot; see Interviews), not-fit callers, finished
  // interviews, and the plan or pack (the pack card and Plan page show those).
  const needs = [];
  const live = (c) => { const j = jobOf(c); return !j || j.status === 'open'; };
  for (const c of cands.filter((x) => x.human_callback && !x.decision && live(x)).sort((a, b) => (b.ended_at || b.applied_at) - (a.ended_at || a.applied_at)).slice(0, 5)) {
    const j = jobOf(c);
    const named = c.name && !/^caller$/i.test(c.name.trim());
    needs.push({ kind: 'human', title: tx('Call back {name}', { name: named ? c.name : (c.phone || tx('a caller')) }), sub: j ? tx('Asked to talk to a person about job {n}', { n: j.number }) : tx('Asked to talk to a person'), at: c.ended_at || c.applied_at, candidateId: c.id, jobId: j?.id || null, phone: named ? c.phone || null : null, action: tx('See the call') });
  }
  for (const c of cands.filter((x) => x.status === 'review' && !x.human_callback && !x.decision && !x.lead_request_id && live(x)).sort((a, b) => (b.ended_at || b.applied_at) - (a.ended_at || a.applied_at)).slice(0, 5)) {
    const j = jobOf(c);
    const why = c.state?.review?.[0] ? txStored(c.state.review[0]) : tx('Needs a look');
    needs.push({ kind: 'review', title: tx("Check {name}'s answers", { name: c.name }), sub: j ? tx('{why} · job {n}', { why, n: j.number }) : why, at: c.ended_at || c.applied_at, candidateId: c.id, jobId: j?.id || null, action: tx('Check answers') });
  }
  for (const j of openJobs) {
    const undecided = new Set(cands.filter((c) => !c.decision).map((c) => c.id));
    const yes = net.leadRequestsForJob(agencyId, j.id).filter((l) => l.status === 'accepted' && (!l.candidateId || undecided.has(l.candidateId)));
    if (yes.length) needs.push({ kind: 'leads', title: yes.length > 1 ? tx('{count} workers want job {n}', { count: yes.length, n: j.number }) : tx('1 worker wants job {n}', { n: j.number }), sub: tx('Kaamyab called them from the network. Their number is unlocked.'), jobId: j.id, action: tx('Meet them') });
  }
  for (const r of jobRows.filter((x) => x.warning)) needs.push({ kind: 'warning', title: tx('Job {n}: {warning}', { n: r.number, warning: r.warning }), sub: tx('Loosen that requirement with your client to get more candidates'), jobId: r.id, action: tx('See the job') });

  // Callers who wanted work you have no job for: demand you could fill.
  const wanted = {};
  for (const c of cands.filter((x) => inRange(x.called_at, week, now + 1))) {
    for (const r of c.state?.answers?.wantedWork?.roles || []) wanted[r] = (wanted[r] || 0) + 1;
  }

  const plan = billing.planView(agencyId, now);
  // The plan never goes in Needs you (rule above); it has its own card.

  return {
    agency, date: now,
    stats: {
      calls: calls.length, callsPrev, afterHours: after, finished, byHour, office: [10, 19],
      shortlisted: sl.length, shortlistedPrev: slPrev,
      interviews: upcomingWeek.length, interviewsToday: interviews.filter((i) => i.today).length,
      joined: joinedWeek, openings, filled: filledAll, openJobs: openJobs.length,
    },
    interviews: upcomingWeek.slice(0, 8),
    needs,
    jobs: jobRows,
    wanted: Object.entries(wanted).map(([role, n]) => ({ role, n, label: ROLES[role] ? roleName(role, reqLang()) : null })).sort((a, b) => b.n - a.n),
    otherWork: otherWorkCallers(agencyId).slice(0, 5),
    otherWorkCount: otherWorkCallers(agencyId).length,
    plan: { name: tx(plan.pack.name), key: plan.pack.key, left: plan.bill.left, allowance: plan.bill.allowance, callsLeft: plan.bill.callsLeft, renewsOn: plan.period.renewsOn, low: plan.low },
  };
}

// ------------------------------------------------------------------ callers who wanted other work
// Hiring-line callers who picked none of the agency's open jobs. They answered a few questions about
// themselves (the general profile); the agency sees them here, under Jobs (Want other work) and on
// Today. They are this agency's own callers, so never in its Kaamyab leads; other agencies and shops
// can find them in the network if they agreed to more calls.

/** What a caller with no job told us about themselves, in their words where we have no label. */
export function generalProfile(c) {
  const a = c.state?.answers || {};
  const roles = (a.wantedWork?.roles?.length ? a.wantedWork.roles : (a.work?.roles || []).filter((r) => r !== 'any'));
  const said = extractRoles(a.wantedWork?.text || '').filter((r) => r !== 'any');
  const unit = (said.length ? said : roles).length && (said.length ? said : roles).every((r) => ROLES[r]?.defaults?.pay_unit === 'day') ? 'day' : 'month';
  return {
    wanted: roles.length ? roles.map((r) => roleName(r, reqLang())).join(', ') : a.wantedWork?.text || null,
    wantedWords: a.wantedWork?.text || null,
    experience: a.experience?.text || null,
    area: a.area?.key ? areaName(a.area.key, reqLang()) : null,
    aadhaar: typeof a.aadhaar?.has === 'boolean' ? a.aadhaar.has : null,
    age: a.age?.value || null,
    pay: a.pay?.value ? { value: a.pay.value, unit } : null,
    join: a.join?.text || null,
    moreCalls: typeof a.pool?.consent === 'boolean' ? a.pool.consent : null,
  };
}

const wantedOther = (c) => c.called_at && !c.lead_request_id && c.state?.flow === 'line' && !(c.rematch_job_id || c.job_id)
  && !['calling', 'on_call'].includes(c.status) && c.state?.endReason !== 'wrong_number';

/** What a job's call captured, for the Callers list: must-haves met, distance, expected pay, start. */
function jobCallFacts(c, j) {
  const a = c.state?.answers || {};
  const fit = c.scorecard?.fit;
  return {
    must: fit && fit.total ? { met: fit.met, total: fit.total } : null,
    km: a.area?.key ? distanceKm(AREA_BY_KEY[a.area.key], AREA_BY_KEY[j.area_key]) : null,
    pay: a.pay?.value ? { value: a.pay.value, unit: j.pay_unit === 'day' ? 'day' : 'month' } : null,
    join: a.join?.text || null,
  };
}

/** Callers to this agency's line who wanted none of its open jobs, newest first, one row per caller. */
export function otherWorkCallers(agencyId) {
  const seen = new Set();
  return agencyCands(agencyId)
    .filter(wantedOther)
    .sort((x, y) => y.called_at - x.called_at)
    .filter((c) => { const k = c.phone || c.id; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((c) => ({ id: c.id, name: c.name, at: c.called_at, status: c.status, finished: !!c.state?.done && ['no_jobs'].includes(c.state?.endReason), ...generalProfile(c) }));
}

/** Every call to this agency, newest first, across jobs (and calls with no job). */
export function allCallers(agencyId, { q = '' } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  // Calls to the hiring line only: Kaamyab's own calls to network workers are under the job's calls.
  const STATUS = { fit: 'Shortlisted', rematched: 'Shortlisted', review: 'Needs review', callback: 'Call back', calling: 'Calling', on_call: 'On the call', not_fit: 'Not fit' };
  const placed = new Set(store.db.prepare('SELECT candidate_id FROM placements WHERE agency_id = ?').all(agencyId).map((r) => r.candidate_id));
  return agencyCands(agencyId)
    .filter((c) => c.called_at && !c.lead_request_id)
    .filter((c) => !needle || (c.name || '').toLowerCase().includes(needle) || (c.phone || '').includes(needle))
    .sort((a, b) => b.called_at - a.called_at)
    .slice(0, 300)
    .map((c) => {
      const j = findJob(c.rematch_job_id || c.job_id);
      const area = c.state?.answers?.area?.key;
      const wanted = c.state?.answers?.wantedWork?.roles || [];
      return {
        id: c.id, name: c.name, language: langName(c.lang),
        area: area ? areaName(area, reqLang()) : null, at: c.called_at,
        job: j ? { id: j.id, number: j.number, label: label(j) } : null,
        status: placed.has(c.id) ? 'Joined' : !j && c.status === 'not_fit' ? 'Wanted other work' : STATUS[c.status] || c.status,
        wanted: wanted.length ? wanted.join(', ') : null,
        summary: c.summary || '',
        // Callers has two tabs. Interested in a listed job: opens them under that job, with what the
        // job's call asks (must-haves met, distance, pay, start). Wanted other work: opens their
        // profile card, with what the general questions ask.
        listed: !!j,
        profile: j ? null : generalProfile(c),
        jobCall: j ? jobCallFacts(c, j) : null,
        // How the call ended, for the Wanted other work tab (every row there wanted other work).
        call: j ? null : { not_fit: 'Finished', callback: 'Ended early', review: 'Asked for a person', on_call: 'On the call', calling: 'On the call' }[c.status] || 'Finished',
      };
    });
}

// ------------------------------------------------------------------ New job: paste a listing

const ROLE_WORDS = [
  ['security_supervisor', /supervisor|सुपरवा/i],
  ['security_guard', /security|guard|watchman|सिक्यु|सिक्यो|गार्ड|चौकीदार/i],
  ['housekeeping', /housekeep|cleaning|cleaner|sweeper|हाउसकी|सफाई|साफ/i],
  ['loader', /loader|loading|लोडर/i],
  ['packer', /packer|packing|पैकर|पॅकर/i],
  ['picker', /picker|picking|warehouse|पिकर|वेअरहाउस|वेयरहाउस/i],
  ['delivery_rider', /delivery|rider|डिलीवरी|डिलिव्हरी/i],
  ['kitchen_helper', /kitchen\s*helper|helper in (?:the )?kitchen|dish ?wash|किचन हेल्पर|रसोई/i],
  ['cook', /\bcooks?\b|\bchef\b|कुक|रसोइया|स्वयंपाकी|आचारी/i],
  ['waiter', /waiters?|waitress|steward|serving staff|वेटर/i],
  ['bouncer', /bouncers?|बाउंसर/i],
  ['banquet_server', /banquet|catering|servers?\b|बैंक्वेट|कैटरिंग/i],
  ['shop_helper', /shop\s*(?:helper|boy|assistant)|store\s*(?:helper|assistant)|दुकान/i],
  ['gardener', /garden|\bmali\b|माली|माळी/i],
  ['plumber', /plumb|प्लंबर/i],
  ['electrician', /electrician|wireman|इलेक्ट्रीशियन|इलेक्ट्रिशियन/i],
  ['barber', /barber|hair ?cut|salon|नाई|न्हावी/i],
  ['carpenter', /carpent|furniture|बढ़ई|सुतार/i],
];
const num = (s) => Number(String(s).replace(/[,\s]/g, ''));

/** Fills the New job fields from a pasted listing (rules only; the agency checks before publishing). */
export function parseListing(text) {
  const t = String(text || '').slice(0, 2000);
  const low = t.toLowerCase();
  const out = { found: [] };
  const hit = (k, v) => { if (v !== null && v !== undefined && v !== '') { out[k] = v; out.found.push(k); } };
  hit('role_key', ROLE_WORDS.find(([, re]) => re.test(t))?.[0] || null);
  const areas = AREAS.filter((a) => low.includes(a.en.toLowerCase()) || (a.hi && t.includes(a.hi)) || (a.mr && t.includes(a.mr)))
    .map((a) => ({ a, at: Math.min(...[a.en.toLowerCase(), a.hi, a.mr].filter(Boolean).map((n) => { const i = low.indexOf(n.toLowerCase()); return i < 0 ? 1e9 : i; })) }))
    .sort((x, y) => x.at - y.at);
  hit('area_key', areas[0]?.a.key || null);
  const pay = t.match(/(?:salary|pay|ctc|wage|पगार|वेतन|सैलरी)\D{0,15}(\d{1,2}[,\s]?\d{3})/i) || t.match(/₹\s?(\d{1,2}[,\s]?\d{3})/) || t.match(/(\d{1,2}[,\s]?\d{3})\s*(?:\/-|rs|rupees|per month|pm|p\.m)/i);
  if (pay) hit('pay', num(pay[1]));
  if (/in[- ]hand/i.test(t)) hit('pay_note', 'in hand');
  if (/\bpf\b|provident/i.test(t)) hit('pf', !/no\s+pf/i.test(t));
  const night = /night|रात्र|रात/i.test(t);
  const day = /\bday\s+(?:shift|duty)|दिवस|दिन/i.test(t);
  if (night || day) hit('shift_type', night ? 'night' : 'day');
  const hours = t.match(/(\d{1,2})\s*(?:hrs?|hours?|तास|घंटे)/i);
  if (hours) hit('shift_hours', Number(hours[1]));
  const range = t.match(/(\d{1,2})\s*(am|pm)?\s*(?:to|-|–|ते|से)\s*(\d{1,2})\s*(am|pm)/i);
  if (range) {
    const h = (n, ap) => (ap?.toLowerCase() === 'pm' && n < 12 ? n + 12 : ap?.toLowerCase() === 'am' && n === 12 ? 0 : n);
    const s0 = h(Number(range[1]), range[2] || (range[4]?.toLowerCase() === 'am' ? 'pm' : 'am'));
    const e0 = h(Number(range[3]), range[4]);
    hit('shift_start', `${String(s0).padStart(2, '0')}:00`);
    hit('shift_end', `${String(e0).padStart(2, '0')}:00`);
  } else if (out.shift_type && out.role_key) {
    const d = ROLES[out.role_key].defaults;
    const hrs = out.shift_hours || 12;
    const start = out.shift_type === 'night' ? 20 : 8;
    hit('shift_start', out.shift_type === d.shift_type ? d.shift_start : `${String(start).padStart(2, '0')}:00`);
    hit('shift_end', out.shift_type === d.shift_type ? d.shift_end : `${String((start + hrs) % 24).padStart(2, '0')}:00`);
  }
  const days = t.match(/(\d{2})\s*days/i);
  if (days && Number(days[1]) <= 31) hit('days_month', Number(days[1]));
  const age = t.match(/age\D{0,6}(\d{2})\s*(?:-|to|–)\s*(\d{2})/i) || t.match(/(\d{2})\s*(?:-|to|–)\s*(\d{2})\s*(?:years|yrs|वर्षे|साल)/i);
  if (age) { hit('age_min', Number(age[1])); hit('age_max', Number(age[2])); }
  const km = t.match(/(\d{1,2})\s*km/i);
  if (km) hit('max_km', Number(km[1]));
  const openings = t.match(/(\d{1,3})\s*(?:openings|posts|vacanc|positions|जागा|पद)/i) || t.match(/(?:openings|vacancies|posts)\D{0,4}(\d{1,3})/i);
  const people = openings || t.match(/(\d{1,3})\s*(?:people|persons?|staff|candidates|workers|guards|waiters|cooks|helpers|लोग|लोक|जण)\b/i);
  if (people) hit('openings', Number(people[1]));
  const named = t.match(/\b(?:client|company|site)\s*[:\-]\s*([^.,\n]{2,40})/i);
  const client = t.match(/(?:for|at)\s+(?:a\s+|an\s+)?([A-Z][\w&.]*(?:\s+[A-Z][\w&.]*){0,3})/);
  if (named) hit('client', named[1].trim());
  else if (client && client[1].length > 3 && !AREA_BY_KEY[client[1].toLowerCase()]) hit('client', client[1].trim());
  if (/residential society|housing society|society/i.test(t) && !out.client) hit('client', 'Residential society');
  out.must = {
    age: out.age_min ? `Age ${out.age_min}${out.age_max ? ` to ${out.age_max}` : '+'}` : null,
    shift: out.shift_type === 'night' ? `Can do ${out.shift_hours || 12}-hour night duty` : null,
    distance: out.area_key ? `Lives within ${out.max_km || 10} km of ${AREA_BY_KEY[out.area_key].en}` : null,
  };
  return out;
}

// ------------------------------------------------------------------ Get candidates

const WA = {
  mr: (j, n) => `${areaName(j.area_key, 'mr')}मध्ये ${roleName(j.role_key, 'mr')}ची नोकरी. ₹${Number(j.pay).toLocaleString('en-IN')} महिना, ${j.shift_type === 'night' ? 'रात्रपाळी' : 'दिवसपाळी'}. कधीही ${n} वर कॉल करा. कोणतीही फी नाही.`,
  hi: (j, n) => `${areaName(j.area_key, 'hi')} में ${roleName(j.role_key, 'hi')} की नौकरी. ₹${Number(j.pay).toLocaleString('en-IN')} महीना, ${j.shift_type === 'night' ? 'रात की शिफ्ट' : 'दिन की शिफ्ट'}. कभी भी ${n} पर कॉल करें. कोई फीस नहीं.`,
  en: (j, n) => `${roleName(j.role_key, 'en')} job in ${areaName(j.area_key, 'en')}. ₹${Number(j.pay).toLocaleString('en-IN')} a month, ${j.shift_type === 'night' ? 'night shift' : 'day shift'}. Call ${n} any time. No fee.`,
};

export function shareKit(agencyId, jobId, now = Date.now(), baseUrl = '') {
  const j = requireJob(agencyId, jobId);
  const a = agencyInfo(agencyId);
  const link = `${baseUrl}/j/${a.slug}/${j.number}`;
  const texts = Object.fromEntries(['mr', 'hi', 'en'].map((l) => [l, `${WA[l](j, a.hiringNumber)} ${link}`]));
  const leads = net.softLeads(agencyId, jobId, now);
  const src = sourcesFor(agencyId, jobId, now);
  const shortlisted = candidatesForJob(agencyId, jobId).counts.shortlisted;
  return {
    job: { id: j.id, number: j.number, label: label(j), area: areaName(j.area_key, reqLang()), client: j.client, status: j.status },
    hiringNumber: a.hiringNumber, link,
    whatsapp: texts,
    portals: [{ name: tx('Apna listing'), added: true }, { name: tx('Job Hai listing'), added: false }],
    softLeads: { own: leads.own.length, network: leads.network.length },
    sources: src,
    totalCalls: src.reduce((n, s) => n + s.calls, 0),
    byRole: channelsByRole(agencyId, now),
    role: j.role_key,
    shortlisted,
  };
}

// ------------------------------------------------------------------ Candidates and scorecard

const joined = (c) => c.decision === 'joined';
const TABS = {
  shortlisted: (c) => SHORTLISTED.has(c.status) && !joined(c),
  review: (c) => c.status === 'review' && !joined(c),
  callback: (c) => ['callback', 'calling', 'on_call'].includes(c.status),
  not_fit: (c) => c.status === 'not_fit' && !joined(c),
  joined,
};

/** Short-term (dates) or long-term, for the Jobs screen. */
const isShort = (j) => j.duration === 'temporary' || j.duration === 'event';
const payLabel = (j) => tx(j.pay_unit === 'day' ? '{pay} a day' : '{pay} a month', { pay: `₹${Number(j.pay).toLocaleString('en-IN')}` });
const istDate = (iso) => (iso ? Date.parse(`${iso}T00:00:00+05:30`) : null);

/**
 * The Jobs screen: every job with what the agency checks first. "New" counts calls since the agency
 * last opened the job's applications. Short-term jobs show their dates and how many people said yes.
 */
export function jobsBoard(agencyId, now = Date.now()) {
  const cands = agencyCands(agencyId);
  const placements = store.db.prepare("SELECT job_id, candidate_id FROM placements WHERE agency_id = ? AND status = 'working'").all(agencyId);
  const day0 = istDayStart(now);
  const rows = agencyJobs(agencyId).map((j) => {
    // Same rule as the job's applicants page: a network worker who said no on Kaamyab's call is not counted.
    const mine = cands.filter((c) => (c.rematch_job_id || c.job_id) === j.id && !['calling', 'on_call'].includes(c.status) && !(c.lead_request_id && c.state?.endReason === 'declined'));
    const placedIds = new Set(placements.filter((p) => p.job_id === j.id).map((p) => p.candidate_id));
    const filled = placements.filter((p) => p.job_id === j.id).length;
    const shortlisted = mine.filter((c) => SHORTLISTED.has(c.status) && !placedIds.has(c.id)).length;
    const seen = j.seen_at || 0;
    const start = istDate(j.start_date);
    const end = istDate(j.end_date) || start;
    const w = billing.fitWarning(mine);
    return {
      id: j.id, number: j.number, label: label(j), role: roleName(j.role_key, reqLang()), area: areaName(j.area_key, reqLang()), client: j.client || '',
      status: j.status, term: isShort(j) ? 'short' : 'long', duration: j.duration || 'permanent', trade: !!ROLES[j.role_key]?.trade,
      startDate: j.start_date || null, endDate: j.end_date || null,
      startsIn: start ? Math.round((start - day0) / DAY) : null, over: end ? end + DAY <= now : false,
      pay: payLabel(j), openings: Number(j.openings) || 0, filled,
      // For a short-term job, everyone shortlisted has said yes to the dates on the call.
      confirmed: filled + shortlisted,
      calls: mine.length, newCalls: mine.filter((c) => (c.called_at || c.applied_at) > seen).length,
      shortlisted, review: mine.filter((c) => c.status === 'review' && !c.decision).length,
      interviews: mine.filter((c) => SHORTLISTED.has(c.status) && c.slot && !placedIds.has(c.id) && c.decision !== 'not_fit').length,
      lastCall: mine.reduce((m, c) => Math.max(m, c.called_at || 0), 0) || null,
      warning: w ? warnText(w) : null,
    };
  });
  const open = rows.filter((r) => r.status === 'open');
  return {
    long: open.filter((r) => r.term === 'long').sort((a, b) => b.newCalls - a.newCalls || (b.openings - b.filled) - (a.openings - a.filled)),
    short: open.filter((r) => r.term === 'short').sort((a, b) => (a.startsIn ?? 999) - (b.startsIn ?? 999)),
    closed: rows.filter((r) => r.status !== 'open').sort((a, b) => Number(b.number) - Number(a.number)),
  };
}

/** The agency opened this job's applications: calls before now are no longer "new". */
export function markSeen(agencyId, jobId, now = Date.now()) {
  requireJob(agencyId, jobId);
  store.patchJobData(jobId, { seen_at: now });
  return { ok: true };
}

export function candidatesForJob(agencyId, jobId) {
  const j = requireJob(agencyId, jobId);
  const seenAt = j.seen_at || 0;
  const cands = store.listCandidatesForJob(jobId).filter((c) => c.lead_request_id ? !['calling', 'on_call'].includes(c.status) && c.state?.endReason !== 'declined' : true);
  const row = (c) => {
    const area = c.state?.answers?.area?.key;
    return {
      id: c.id, name: c.name, initials: c.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase(),
      language: langName(c.lang) || undefined, area: area ? areaName(area, reqLang()) : null,
      at: c.called_at || c.applied_at, status: c.status, decision: c.decision,
      fit: c.fit_pct ?? c.scorecard?.fit?.pct ?? null, intent: c.intent_pct ?? c.scorecard?.intent?.pct ?? null,
      summary: c.summary || '',
      // A Kaamyab-network lead's number stays hidden until they said yes on the call.
      phone: c.lead_request_id && net.getLeadRequest(c.lead_request_id)?.status !== 'accepted' ? null : c.phone,
      note: txStored(c.note || ''), slotLabel: c.slot ? slotText(c.slot, reqLang()) : null, retryAt: c.retry_at || null,
      met: c.scorecard?.total ? c.scorecard.met : null, total: c.scorecard?.total || null,
      isNew: (c.called_at || c.applied_at) > seenAt,
      // The last confirm call (Kaamyab called to check they applied and are still free).
      availability: c.availability ? { status: c.availability.status, join: c.availability.join || null, keepCalling: c.availability.keepCalling ?? null, at: c.availability.at, callId: c.availability.callId } : null,
    };
  };
  const rows = cands.map(row).sort((a, b) => (b.fit ?? -1) - (a.fit ?? -1) || (b.intent ?? -1) - (a.intent ?? -1) || b.at - a.at);
  const counts = Object.fromEntries(Object.entries(TABS).map(([k, f]) => [k, cands.filter(f).length]));
  const byTab = Object.fromEntries(Object.entries(TABS).map(([k, f]) => [k, rows.filter((r) => f(cands.find((c) => c.id === r.id)))]));
  // Joined: every placement for this job, also ones recorded without a call here.
  const placed = store.db.prepare("SELECT * FROM placements WHERE job_id = ? AND status = 'working' ORDER BY joined_at DESC").all(jobId);
  const seen = new Set(byTab.joined.map((r) => r.id));
  for (const p of placed) {
    if (p.candidate_id && seen.has(p.candidate_id)) { byTab.joined.find((r) => r.id === p.candidate_id).joinedAt = p.joined_at; continue; }
    if (p.candidate_id && cands.some((c) => c.id === p.candidate_id)) {
      const r = rows.find((x) => x.id === p.candidate_id);
      for (const k of Object.keys(byTab)) byTab[k] = byTab[k].filter((x) => x.id !== p.candidate_id);
      byTab.joined.push({ ...r, joinedAt: p.joined_at });
      continue;
    }
    const w = net.getWorker(p.worker_id);
    const area = w?.area_key;
    byTab.joined.push({ id: p.id, placement: true, name: w?.name || tx('Worker'), initials: (w?.name || 'W').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase(), language: langName(w?.lang), area: area ? areaName(area, reqLang()) : null, at: p.joined_at, joinedAt: p.joined_at, fit: null, intent: null, summary: '' });
  }
  for (const k of Object.keys(byTab)) counts[k] = byTab[k].length;
  counts.new = rows.filter((r) => r.isNew).length;
  const start = istDate(j.start_date);
  return {
    job: {
      id: j.id, number: j.number, label: label(j), client: j.client, term: isShort(j) ? 'short' : 'long', duration: j.duration || 'permanent',
      startDate: j.start_date || null, endDate: j.end_date || null, startsIn: start ? Math.round((start - istDayStart(Date.now())) / DAY) : null,
      status: j.status, shift: shiftText(j, reqLang()),
      called: cands.filter((c) => c.called_at).length,
      booked: byTab.shortlisted.filter((r) => r.slotLabel && r.decision !== 'not_fit').length,
      pay: payLabel(j), openings: Number(j.openings) || 0, filled: byTab.joined.length, confirmed: byTab.joined.length + byTab.shortlisted.length,
    },
    counts, tabs: { ...byTab, new: rows.filter((r) => r.isNew) },
    // Kaamyab-leads calls for this job (their own page: Kaamyab calls for this job).
    leadCalls: store.db.prepare('SELECT COUNT(*) n FROM lead_requests WHERE agency_id = ? AND job_id = ?').get(agencyId, jobId).n,
  };
}

const MUST_LABEL = (j) => ({
  age: j.age_max ? tx('Age {min} to {max}', { min: j.age_min || 18, max: j.age_max }) : tx('Age {min}+', { min: j.age_min || 18 }),
  shift: tx(j.shift_type === 'night' ? 'Night duty' : 'Shift timing'),
  distance: tx('Within {km} km of {area}', { km: j.max_km || 10, area: areaName(j.area_key, reqLang()) }),
  aadhaar: tx('Aadhaar'),
});

/** The stored scorecard with its fixed English phrases in the admin's language (worker answers stay as said). */
function localScorecard(sc) {
  if (!sc || reqLang() === 'en') return sc;
  const rj = sc.rematch?.jobId ? findJob(sc.rematch.jobId) : null;
  return {
    ...sc,
    review: (sc.review || []).map((r) => txStored(r)),
    join: sc.join ? txStored(sc.join) : sc.join,
    asked: (sc.asked || []).map((a) => tx(a)),
    rematch: sc.rematch ? { ...sc.rematch, label: rj ? label(rj) : sc.rematch.label, area: rj ? areaName(rj.area_key, reqLang()) : sc.rematch.area } : sc.rematch,
  };
}

export function scorecard(agencyId, id, { recordings = false } = {}) {
  const d = candidateDetail(id);
  const c = store.getCandidate(id);
  const j = findJob(c.rematch_job_id || c.job_id);
  if (j && (j.agency_id || 'quickstaff') !== agencyId) throw httpError(404, 'Candidate not found');
  const sc = c.scorecard || {};
  const area = c.state?.answers?.area?.key;
  const labels = j ? MUST_LABEL(j) : {};
  const must = (sc.must || []).map((m) => ({ key: m.key, label: labels[m.key] || m.label || m.key, pass: m.pass ?? null, evidence: (m.value && m.value !== 'Unclear' ? m.value : m.detail && m.detail !== 'Unclear' ? m.detail : null) || tx('Not answered'), detail: m.value && m.value !== 'Unclear' && m.detail !== 'Unclear' ? m.detail || null : null }));
  const lr = c.lead_request_id ? net.getLeadRequest(c.lead_request_id) : null;
  const locked = !!lr && lr.status !== 'accepted';
  // A worker Kaamyab called for this agency who has not said yes: name and number stay hidden. Until
  // the call gives a fit of its own, fit and must-haves come from their profile (their last call).
  const w = locked ? net.getWorker(c.worker_id) : null;
  const pf = locked && w && j && (sc.fit?.pct === null || sc.fit?.pct === undefined) ? net.profileFit(w, j) : null;
  const masked = locked ? net.maskedName(w?.name || d.name) : null;
  const profile = pf ? {
    fit: { pct: pf.pct, met: pf.met, total: pf.total },
    intent: w.intent_pct ?? null, intentWhy: w.intent || '',
    must: pf.items.map((i) => ({ key: i.key, label: labels[i.key] || i.key, pass: i.pass ?? null, evidence: i.key === 'distance' && i.km !== null ? tx('{km} km away', { km: i.km }) : i.pass === null ? tx('Not answered') : tx('From their last call') })),
    summary: [(w.roles || []).map((r) => roleName(r, reqLang())).join(', '), w.experience_years ? tx('{n} years', { n: w.experience_years }) : ''].filter(Boolean).join(' · '),
  } : null;
  return {
    ...d,
    ...(locked ? { name: masked, initials: masked.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase(), summary: d.summary || profile?.summary || '' } : {}),
    phone: locked ? null : d.phone,
    locked,
    lead: lr ? { status: lr.status, tries: lr.tries } : null,
    profile,
    workerId: c.worker_id || net.workerByPhone(c.phone)?.id || null,
    area: area ? areaName(area, reqLang()) : null,
    km: area && j ? distanceKm(AREA_BY_KEY[area], AREA_BY_KEY[j.area_key]) : null,
    heardFrom: c.state?.answers?.heard ? sourceLabel(c.state.answers.heard.key || 'other') : null,
    job: j ? { id: j.id, number: j.number, label: label(j), slots: (j.slots || []).map((s) => ({ value: s, label: slotText(s, reqLang()) })) } : null,
    fit: sc.fit && reqLang() !== 'en' ? { ...sc.fit, items: (sc.fit.items || []).map((i) => ({ ...i, label: tx(i.label) })) } : sc.fit || null,
    intent: sc.intent && reqLang() !== 'en' ? { ...sc.intent, signals: (sc.intent.signals || []).map((x) => ({ ...x, label: tx(x.label), why: txStored(x.why) })) } : sc.intent || null,
    scorecard: localScorecard(d.scorecard),
    must,
    terms: sc.terms || null,
    pool: sc.pool || null,
    phoneCall: c.phone_call ? { via: c.phone_call.via || null, duration: c.phone_call.duration || null, hasRecording: !!(recordings && c.phone_call.interaction_id), transcript: c.phone_call.transcript || null } : null,
    placed: !!store.db.prepare('SELECT 1 FROM placements WHERE candidate_id = ?').get(id),
    // No job picked on the call: what they told us about themselves, in place of fit and intent.
    general: !j && !c.lead_request_id ? generalProfile(c) : null,
  };
}

// ------------------------------------------------------------------ public job link

export function jobLink(slug, number, lang = 'mr', ref = null) {
  const a = net.getAgencyBySlug(String(slug));
  if (!a) throw httpError(404, 'Job not found');
  const j = agencyJobs(a.id).find((x) => String(x.number) === String(number));
  if (!j || j.status !== 'open' || j.private) throw httpError(404, 'This job is closed');
  const s = jobSummary(j, lang);
  const referrer = ref ? net.workerByReferral(ref) : null;
  return {
    agency: a.name, slug: a.slug, hiringNumber: a.hiring_number,
    job: { id: j.id, number: j.number, role: s.role, area: s.area, pay: j.pay, shift: shiftText(j, lang), days: daysText(j, lang), languages: j.languages },
    referrer: referrer?.name || null,
  };
}

/** "Give a missed call" / "Call me" from the job link: the line calls the worker back about this job. */
export function requestCall(slug, number, { phone, lang = 'mr', ref = null, channel = 'call_me' }, now = Date.now()) {
  const info = jobLink(slug, number, lang, ref);
  const p = String(phone || '').replace(/\D/g, '').slice(-10);
  if (!/^[6-9]\d{9}$/.test(p)) throw httpError(400, 'Enter a 10-digit mobile number');
  const a = net.getAgencyBySlug(slug);
  const id = startLineCall({ agencyId: a.id, lang, phone: p, jobId: info.job.id }, now);
  return { id, job: info.job };
}
