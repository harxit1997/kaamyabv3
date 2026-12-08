// The agency's screens (v3): Today, New job (paste a listing), Get candidates, Candidates and
// scorecard, and the public job-link page for workers. Every number here is computed by code.

import * as store from './db.js';
import * as net from './network.js';
import { allJobs, candidateDetail, findJob, jobSummary, startLineCall, httpError } from './service.js';
import { AREAS, AREA_BY_KEY, areaName, distanceKm } from './engine/areas.js';
import { ROLES, roleName, shiftText, daysText, slotText } from './engine/i18n.js';

const DAY = 86400000;
const CHANNEL = {
  referral: 'Worker referrals', whatsapp_link: 'WhatsApp groups', missed_call: 'Missed calls', portal: 'Job portals',
  network: 'Network leads', inbound_call: 'Called the line', pool_invite: 'Your own pool', app: 'Kaamyab app', call_me: 'Asked for a call',
};
const SHORT = { referral: 'Referrals', whatsapp_link: 'WhatsApp', missed_call: 'Missed calls', portal: 'Job portals', network: 'Network leads', inbound_call: 'Direct calls', pool_invite: 'Own pool', app: 'App', call_me: 'Call me' };
const SHORTLISTED = new Set(['fit', 'rematched']);
const label = (j) => (j ? `${roleName(j.role_key, 'en')} · ${areaName(j.area_key, 'en')}` : '');
const startOfDay = (now) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); };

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

/** Line-stat rows (seeded demo aggregates) plus the real calls in this database. */
function statRows(agencyId, where = '', ...args) {
  return store.db.prepare(`SELECT * FROM line_stats WHERE agency_id = ? ${where}`).all(agencyId, ...args);
}

/** Per job and source: calls, shortlisted and joined in the last 7 days (demo aggregates + real rows). */
function sourcesFor(agencyId, jobId, now) {
  const out = {};
  const add = (ch, calls, sl, joined) => {
    const k = ch || 'inbound_call';
    out[k] ||= { key: k, label: CHANNEL[k] || k, calls: 0, shortlisted: 0, joined: 0 };
    out[k].calls += calls; out[k].shortlisted += sl; out[k].joined += joined;
  };
  for (const r of statRows(agencyId, "AND job_id = ? AND day = '7d'", jobId)) add(r.channel, r.calls, r.shortlisted, r.joined);
  const placed = new Set(store.db.prepare('SELECT candidate_id FROM placements WHERE job_id = ?').all(jobId).map((r) => r.candidate_id));
  for (const c of store.listCandidatesForJob(jobId)) {
    if (now - c.applied_at > 7 * DAY || !c.called_at) continue;
    add(c.channel, 1, SHORTLISTED.has(c.status) ? 1 : 0, placed.has(c.id) ? 1 : 0);
  }
  return Object.values(out).sort((a, b) => b.calls - a.calls);
}

export function today(agencyId, now = Date.now()) {
  const agency = agencyInfo(agencyId);
  const day0 = startOfDay(now);
  const cands = agencyCands(agencyId);
  const todays = cands.filter((c) => c.called_at && c.called_at >= day0);
  const hourly = Array.from({ length: 24 }, () => 0);
  for (const r of statRows(agencyId, "AND day = 'today' AND channel = 'all'")) hourly[r.hour] += r.calls;
  for (const c of todays) hourly[new Date(c.called_at).getHours()] += 1;
  const finishedSeed = statRows(agencyId, "AND day = 'today' AND channel = 'all'").reduce((n, r) => n + r.finished, 0);
  const answered = hourly.reduce((a, b) => a + b, 0);
  const finished = finishedSeed + todays.filter((c) => c.state?.done && !['silence', 'human'].includes(c.state?.endReason)).length;
  const afterHours = hourly.reduce((n, v, h) => n + (h < 10 || h >= 19 ? v : 0), 0);
  const open = agencyJobs(agencyId).filter((j) => j.status === 'open' && j.number && Number(j.number) >= 214);
  const openAll = agencyJobs(agencyId).filter((j) => j.status === 'open');
  const placements = net.placementsView(agencyId, now);
  const weekJoins = placements.list.filter((p) => now - p.joinedAt <= 7 * DAY);

  const jobs = (open.length ? open : openAll).map((j) => {
    const src = sourcesFor(agencyId, j.id, now);
    const filled = store.db.prepare("SELECT COUNT(*) n FROM placements WHERE job_id = ? AND status = 'working'").get(j.id).n;
    return {
      id: j.id, number: j.number, label: label(j), client: j.client, openings: j.openings,
      calls: src.reduce((n, s) => n + s.calls, 0), shortlisted: src.reduce((n, s) => n + s.shortlisted, 0), filled,
      topSource: src[0] ? SHORT[src[0].key] || src[0].label : null,
    };
  });

  // Needs you: asked for a person, needs review, network leads that said yes, day-7 calls due.
  const needs = [];
  const jobOf = (c) => findJob(c.rematch_job_id || c.job_id);
  const live = (c) => { const j = jobOf(c); return !j || j.status === 'open'; };
  for (const c of cands.filter((x) => x.human_callback && !x.decision && live(x)).sort((a, b) => b.applied_at - a.applied_at).slice(0, 3)) {
    const j = jobOf(c);
    needs.push({ kind: 'human', title: `${c.name} asked for a person`, number: j?.number || null, sub: j ? roleName(j.role_key, 'en') : 'Before picking a job', at: c.ended_at || c.applied_at, candidateId: c.id, jobId: j?.id || null, action: 'Call', phone: c.phone });
  }
  for (const c of cands.filter((x) => x.status === 'review' && !x.human_callback && !x.decision && live(x)).sort((a, b) => b.applied_at - a.applied_at).slice(0, 3)) {
    const j = jobOf(c);
    const why = c.state?.review?.[0] || 'Needs a look';
    needs.push({ kind: 'review', title: `${c.name}: ${why.charAt(0).toLowerCase()}${why.slice(1)}`, number: j?.number || null, sub: j ? label(j) : '', at: c.ended_at || c.applied_at, candidateId: c.id, jobId: j?.id || null, action: 'Review' });
  }
  for (const j of openAll) {
    const yes = net.leadRequestsForJob(agencyId, j.id).filter((l) => l.status === 'accepted');
    if (yes.length) needs.push({ kind: 'leads', title: `${yes.length} network lead${yes.length > 1 ? 's' : ''} said yes to job ${j.number}`, sub: 'Interviews done, scorecards ready', jobId: j.id, action: 'Open' });
  }
  const due = placements.list.filter((p) => ['due', 'upcoming'].includes(p.day7) && p.dueOn - now < 2 * DAY);
  if (due.length) needs.push({ kind: 'day7', title: 'Day-7 check-ins due', sub: due.slice(0, 2).map((p) => `${p.worker} ${p.dueOn <= now ? 'today' : 'tomorrow'}`).join(', '), action: 'See' });

  const leadCount = openAll.reduce((acc, j) => {
    try { const s = net.softLeads(agencyId, j.id, now); s.own.forEach((r) => acc.own.add(r.id)); s.network.forEach((r) => acc.network.add(r.id)); } catch { /* closed job */ }
    return acc;
  }, { own: new Set(), network: new Set() });

  return {
    agency, date: now,
    stats: {
      answered, finished, finishedPct: answered ? Math.round((finished / answered) * 100) : 0,
      shortlisted: jobs.reduce((n, j) => n + j.shortlisted, 0), openJobs: jobs.length,
      joinedWeek: weekJoins.length, joinedFromLeads: weekJoins.filter((p) => p.lead).length,
    },
    hourly, afterHours,
    needs,
    jobs,
    softLeads: { own: leadCount.own.size, network: leadCount.network.size },
    demo: true,
  };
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
  if (openings) hit('openings', Number(openings[1]));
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
  mr: (j, n) => `${areaName(j.area_key, 'mr')}मध्ये ${roleName(j.role_key, 'mr')}ची नोकरी. ₹${Number(j.pay).toLocaleString('en-IN')} महिना, ${j.shift_type === 'night' ? 'रात्रपाळी' : 'दिवसपाळी'}. ${n} वर कॉल करा किंवा मिस्ड कॉल द्या. कोणतीही फी नाही.`,
  hi: (j, n) => `${areaName(j.area_key, 'hi')} में ${roleName(j.role_key, 'hi')} की नौकरी. ₹${Number(j.pay).toLocaleString('en-IN')} महीना, ${j.shift_type === 'night' ? 'रात की शिफ्ट' : 'दिन की शिफ्ट'}. ${n} पर कॉल करें या मिस्ड कॉल दें. कोई फीस नहीं.`,
  en: (j, n) => `${roleName(j.role_key, 'en')} job in ${areaName(j.area_key, 'en')}. ₹${Number(j.pay).toLocaleString('en-IN')} a month, ${j.shift_type === 'night' ? 'night shift' : 'day shift'}. Call or give a missed call on ${n}. No fee.`,
};

export function shareKit(agencyId, jobId, now = Date.now(), baseUrl = '') {
  const j = requireJob(agencyId, jobId);
  const a = agencyInfo(agencyId);
  const link = `${baseUrl}/j/${a.slug}/${j.number}`;
  const texts = Object.fromEntries(['mr', 'hi', 'en'].map((l) => [l, `${WA[l](j, a.hiringNumber)} ${link}`]));
  const working = store.db.prepare("SELECT COUNT(*) n FROM placements WHERE agency_id = ? AND status = 'working'").get(agencyId).n;
  const leads = net.softLeads(agencyId, jobId, now);
  const src = sourcesFor(agencyId, jobId, now);
  const shortlisted = store.listCandidatesForJob(jobId).filter((c) => SHORTLISTED.has(c.status)).length + statRows(agencyId, "AND job_id = ? AND day = '7d'", jobId).reduce((n, r) => n + r.shortlisted, 0);
  return {
    job: { id: j.id, number: j.number, label: label(j), client: j.client, status: j.status },
    hiringNumber: a.hiringNumber, link,
    whatsapp: texts,
    referral: { workers: working, bonus: j.referral_bonus || a.referralBonus || 0, text: `${texts.mr}` },
    portals: [{ name: 'Apna listing', added: true }, { name: 'Job Hai listing', added: false }],
    softLeads: { own: leads.own.length, network: leads.network.length },
    sources: src,
    totalCalls: src.reduce((n, s) => n + s.calls, 0),
    shortlisted,
  };
}

// ------------------------------------------------------------------ Candidates and scorecard

const TABS = { shortlisted: (c) => SHORTLISTED.has(c.status), review: (c) => c.status === 'review', callback: (c) => ['callback', 'calling', 'on_call'].includes(c.status), not_fit: (c) => c.status === 'not_fit' };

export function candidatesForJob(agencyId, jobId) {
  const j = requireJob(agencyId, jobId);
  const cands = store.listCandidatesForJob(jobId).filter((c) => c.lead_request_id ? !['calling', 'on_call'].includes(c.status) && c.state?.endReason !== 'declined' : true);
  const row = (c) => {
    const ref = c.referred_by ? net.getWorker(c.referred_by) : null;
    const area = c.state?.answers?.area?.key;
    return {
      id: c.id, name: c.name, initials: c.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase(),
      language: { hi: 'Hindi', mr: 'Marathi', en: 'English' }[c.lang], area: area ? areaName(area, 'en') : null,
      channel: SHORT[c.channel] || 'Direct call', channelKey: c.channel, referrer: ref ? ref.name : null,
      at: c.called_at || c.applied_at, status: c.status, decision: c.decision,
      fit: c.fit_pct ?? c.scorecard?.fit?.pct ?? null, intent: c.intent_pct ?? c.scorecard?.intent?.pct ?? null,
      summary: c.summary || '',
    };
  };
  const rows = cands.map(row).sort((a, b) => (b.fit ?? -1) - (a.fit ?? -1) || (b.intent ?? -1) - (a.intent ?? -1) || b.at - a.at);
  const counts = Object.fromEntries(Object.entries(TABS).map(([k, f]) => [k, cands.filter(f).length]));
  const byTab = Object.fromEntries(Object.entries(TABS).map(([k, f]) => [k, rows.filter((r) => f(cands.find((c) => c.id === r.id)))]));
  return { job: { id: j.id, number: j.number, label: label(j), client: j.client }, counts, tabs: byTab };
}

const MUST_LABEL = (j) => ({
  age: `Age ${j.age_min || 18}${j.age_max ? ` to ${j.age_max}` : '+'}`,
  shift: j.shift_type === 'night' ? 'Night duty' : 'Shift timing',
  distance: `Within ${j.max_km || 10} km of ${areaName(j.area_key, 'en')}`,
  aadhaar: 'Aadhaar',
});

export function scorecard(agencyId, id, { recordings = false } = {}) {
  const d = candidateDetail(id);
  const c = store.getCandidate(id);
  const j = findJob(c.rematch_job_id || c.job_id);
  if (j && (j.agency_id || 'quickstaff') !== agencyId) throw httpError(404, 'Candidate not found');
  const sc = c.scorecard || {};
  const ref = c.referred_by ? net.getWorker(c.referred_by) : null;
  const area = c.state?.answers?.area?.key;
  const labels = j ? MUST_LABEL(j) : {};
  const must = (sc.must || []).map((m) => ({ key: m.key, label: labels[m.key] || m.label || m.key, pass: m.pass ?? null, evidence: [m.value, m.detail].filter((x) => x && x !== 'Unclear').join(', ') || 'Not answered' }));
  const lr = c.lead_request_id ? net.getLeadRequest(c.lead_request_id) : null;
  const locked = !!lr && lr.status !== 'accepted';
  return {
    ...d,
    phone: locked ? null : d.phone,
    locked,
    area: area ? areaName(area, 'en') : null,
    km: area && j ? distanceKm(AREA_BY_KEY[area], AREA_BY_KEY[j.area_key]) : null,
    channel: SHORT[c.channel] || 'Direct call',
    referrer: ref?.name || null,
    job: j ? { id: j.id, number: j.number, label: label(j), slots: (j.slots || []).map((s) => ({ value: s, label: slotText(s, 'en') })) } : null,
    fit: sc.fit || null,
    intent: sc.intent || null,
    must,
    terms: sc.terms || null,
    pool: sc.pool || null,
    phoneCall: c.phone_call ? { via: c.phone_call.via || null, duration: c.phone_call.duration || null, hasRecording: !!(recordings && c.phone_call.interaction_id), transcript: c.phone_call.transcript || null } : null,
    placed: !!store.db.prepare('SELECT 1 FROM placements WHERE candidate_id = ?').get(id),
  };
}

// ------------------------------------------------------------------ public job link

export function jobLink(slug, number, lang = 'mr', ref = null) {
  const a = net.getAgencyBySlug(String(slug));
  if (!a) throw httpError(404, 'Job not found');
  const j = agencyJobs(a.id).find((x) => String(x.number) === String(number));
  if (!j || j.status !== 'open') throw httpError(404, 'This job is closed');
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
  const id = startLineCall({ agencyId: a.id, lang, phone: p, jobId: info.job.id, channel: ref ? 'referral' : channel, ref }, now);
  return { id, job: info.job };
}
