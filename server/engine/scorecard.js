// Turns a finished interview state into the recruiter's scorecard and a one-line summary.
// Everything here is in English: the recruiter dashboard is English, the transcript keeps
// the candidate's own words alongside.

import { AREA_BY_KEY, areaName, distanceKm } from './areas.js';
import { evaluateMustHaves } from './interview.js';
import { joinText, roleName } from './i18n.js';

const TOPIC_LABELS = { pf: 'PF', pay: 'Pay', weekly_off: 'Weekly off', timing: 'Timings', transport: 'Transport', food: 'Food', uniform: 'Uniform', overtime: 'Overtime', work: 'The work', location: 'Location', documents: 'Documents' };

export function buildScorecard(state, job, jobs) {
  const probe = structuredClone(state);
  const { evidence } = evaluateMustHaves(probe, job);
  const a = state.answers;
  const must = [];
  const mh = job.must_haves || {};
  const confirmed = !!a.readbackConfirmed;

  if (mh.distance !== false) {
    const e = evidence.distance || {};
    must.push({
      key: 'distance', label: 'Distance', pass: e.pass ?? null,
      value: e.area ? areaName(e.area, 'en') : a.area?.near === true ? 'Within 10 km' : a.area?.near === false ? 'Over 10 km' : 'Unclear',
      detail: e.km ? `About ${e.km} km` : a.area?.near !== undefined && a.area?.near !== null ? 'Said yes/no to 10 km' : 'Not understood',
    });
  }
  if (mh.shift !== false) {
    const e = evidence.shift || {};
    must.push({
      key: 'shift', label: job.shift_type === 'night' ? 'Night shift' : 'Day shift', pass: e.pass ?? null,
      value: e.pass === true ? 'Okay' : e.pass === false ? 'Not okay' : 'Unclear',
      detail: confirmed ? 'Confirmed on read-back' : 'Not read back',
    });
  }
  if (mh.aadhaar !== false) {
    const e = evidence.aadhaar || {};
    must.push({
      key: 'aadhaar', label: 'Aadhaar', pass: e.pass ?? null,
      value: e.pass === true ? 'Has it' : e.pass === false ? 'No Aadhaar' : 'Unclear',
      detail: e.pass === true ? 'Will bring original' : e.pass === false ? 'Required for this job' : 'Not understood',
    });
  }
  if (mh.age !== false) {
    const e = evidence.age || {};
    const range = job.age_max ? `${job.age_min || 18} to ${job.age_max}` : `${job.age_min || 18}+`;
    must.push({
      key: 'age', label: 'Age', pass: e.pass ?? null,
      value: e.value ? String(e.value) : e.pass === true ? `${range}` : e.pass === false ? 'Outside the range' : 'Unclear',
      detail: e.pass === true ? `${range} met` : e.pass === false ? `Needs ${range}` : 'Not understood',
    });
  }
  // Short-term dates, reading and police verification: plain yes/no answers.
  const YN = { dates: ['Dates', 'Can come', "Can't come"], read: ['Can read', 'Yes', 'No'], police: ['Police verification', 'Will do it', "Won't do it"] };
  for (const key of ['dates', 'read', 'police']) {
    if (!evidence[key]) continue;
    const e = evidence[key];
    const [label, yes, no] = YN[key];
    must.push({ key, label: key === 'dates' && job.start_date ? `Dates ${job.start_date}${job.end_date && job.end_date !== job.start_date ? ` to ${job.end_date}` : ''}` : label, pass: e.pass ?? null, value: e.pass === true ? yes : e.pass === false ? no : 'Unclear', detail: confirmed ? 'Confirmed on read-back' : 'Not read back' });
  }
  // Preferred requirements: shown with the rest, but they do not count towards fit.
  for (const m of must) if (evidence[m.key]?.preferred) m.preferred = true;
  // A call that ended before any must-have was answered has no "x of 4".
  const anyAnswered = must.some((m) => m.pass !== null);
  const counted = must.filter((m) => !m.preferred);
  const met = counted.filter((m) => m.pass === true).length;

  const answers = ['q1', 'q2', 'q3']
    .map((k, i) => (a[k] ? { label: a[k].label || job.questions?.[i]?.label || `Question ${i + 1}`, text: a[k].text, text_en: a[k].text_en, unclear: !!a[k].unclear } : null))
    .filter(Boolean);

  const rematchJob = state.rematchJobId ? jobs.find((j) => j.id === state.rematchJobId) : null;
  return {
    must,
    met,
    total: anyAnswered ? counted.length : 0,
    answers,
    pay: a.pay?.value ?? null,
    join: joinText(a.join?.key) ?? null,
    asked: [...(a.topics || []).map((t) => TOPIC_LABELS[t] || t), ...(a.otherQuestions || []).map(() => 'Other')].filter((v, i, arr) => arr.indexOf(v) === i),
    otherQuestions: a.otherQuestions || [],
    outcome: state.outcome,
    endReason: state.endReason,
    slot: state.slot,
    rematch: rematchJob ? { jobId: rematchJob.id, label: `${roleName(rematchJob.role_key, 'en')} · ${areaName(rematchJob.area_key, 'en')}`, area: areaName(rematchJob.area_key, 'en') } : null,
    review: state.review,
    readbackConfirmed: confirmed,
  };
}

function firstClause(text, max = 60) {
  if (!text) return '';
  const s = text.split(/[.;:]/)[0].trim().replace(/[,\s]+$/, '');
  if (s.length <= max) return s;
  // Cut at a whole word, never mid-word.
  const cut = s.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : max).replace(/[,\s]+$/, '');
}

/** Rule-based one-line summary for the dashboard row. */
export function summarize(sc, job) {
  const d = sc.must.find((m) => m.key === 'distance');
  const shift = sc.must.find((m) => m.key === 'shift');
  const lead = [];
  if (d?.detail?.startsWith('About')) lead.push(`${d.detail.replace('About ', '')} away`);
  if (shift?.pass === true && job.shift_type === 'night') lead.push('night shift OK');

  switch (sc.outcome) {
    case 'fit': {
      const exp = sc.answers[1]?.text_en ? firstClause(sc.answers[1].text_en.replace(/^(yes|no)[,.]?\s*/i, ''), 64) : '';
      const expText = exp ? exp[0].toUpperCase() + exp.slice(1) : '';
      const day = sc.join && /day$/.test(sc.join) && !/^(Today)$/.test(sc.join) ? sc.join : sc.join?.toLowerCase();
      const tail = sc.join ? `Can join ${day}.` : '';
      return [lead.join(', ') + (lead.length ? '.' : ''), expText ? `${expText}.` : '', tail].filter(Boolean).join(' ');
    }
    case 'rematched': {
      const failed = sc.must.find((m) => m.pass === false);
      const why = failed?.key === 'distance' ? `${d.detail.replace('About ', '')} away.` : failed?.key === 'shift' ? 'Not okay with night shift.' : '';
      return `${why} Accepted the ${sc.rematch?.label || 'other'} job instead.`.trim();
    }
    case 'not_fit': {
      const failed = sc.must.find((m) => m.pass === false);
      const why = { distance: 'Lives too far', shift: 'Shift does not suit', aadhaar: 'No Aadhaar yet', age: 'Age outside the range' }[failed?.key] || 'Must-have not met';
      return `${why}. No other open job matched.`;
    }
    case 'review': {
      const metAll = sc.must.length && sc.must.every((m) => m.pass === true);
      const reasons = sc.review.filter((r) => r !== 'Asked for a person');
      const unclearAnswer = sc.answers.some((x) => x.unclear);
      const parts = [];
      if (metAll) parts.push('All must-haves met.');
      if (unclearAnswer) parts.push('Scenario answer unclear.');
      else if (reasons.length) parts.push(`${reasons[0]}.`);
      if (sc.review.includes('Asked for a person')) parts.push('Wants a call from a person.');
      return parts.join(' ');
    }
    case 'callback':
      return sc.endReason === 'declined' ? 'Asked to be called later.' : 'Line went silent. Kaamyab will call again.';
    default:
      return '';
  }
}

export function distanceFor(state, job) {
  const home = AREA_BY_KEY[state.answers.area?.key];
  return home ? distanceKm(home, AREA_BY_KEY[job.area_key]) : null;
}
