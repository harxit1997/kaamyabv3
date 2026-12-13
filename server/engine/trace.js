// What the engine did on one turn, as events for the Live engine log. Pure: compares the state
// before and after a turn. Reports decisions that code already made; decides nothing itself.

import { areaName } from './areas.js';
import { roleName } from './i18n.js';
import { evaluateMustHaves } from './interview.js';

const LANGS = ['en', 'hi', 'mr'];
const names = (fn) => Object.fromEntries(LANGS.map((l) => [l, fn(l)]));
export const areaNames = (key) => (key ? names((l) => areaName(key, l)) : null);
export const roleNames = (key) => (key ? names((l) => roleName(key, l)) : null);

/** A job as the log shows it: number, role and area in all three languages, pay. */
export function jobBrief(job, km = null) {
  if (!job) return null;
  return { id: job.id, number: job.number || null, role: roleNames(job.role_key), area: areaNames(job.area_key), pay: job.pay ?? null, payUnit: job.pay_unit || null, ...(km != null ? { km } : {}) };
}

const jobOf = (ctx, id) => (id ? ctx?.jobs?.find((j) => j.id === id) || (ctx?.job?.id === id ? ctx.job : null) : null);
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * @param prev  state before the turn
 * @param next  state after the turn
 * @param ctx   engine context ({ jobs })
 * @returns [{ type, data }]
 */
export function turnEvents(prev, next, ctx) {
  const out = [];
  const push = (type, data) => out.push({ type, data });
  const pa = prev?.answers || {};
  const na = next?.answers || {};

  if (prev?.step === 'language' && next.step !== 'language' && next.lang) push('lang', { lang: next.lang });

  // Answers the engine accepted this turn.
  if (na.area && (pa.area?.key !== na.area.key || pa.area?.near !== na.area.near)) push('area', { area: areaNames(na.area.key), near: na.area.near ?? null });
  if (!same(pa.pay, na.pay) && na.pay?.value != null) push('pay', { value: na.pay.value });
  if (!same(pa.join, na.join) && na.join?.key) push('join', { key: na.join.key });
  if (!same(pa.name, na.name) && na.name?.value) push('name', { value: na.name.value });

  // The caller changed an earlier answer (a moment worth pointing at in a demo).
  if (pa.area?.key && na.area?.key && pa.area.key !== na.area.key) push('changed', { what: 'area', from: areaNames(pa.area.key), to: areaNames(na.area.key) });
  if (pa.name?.value && na.name?.value && pa.name.value !== na.name.value) push('changed', { what: 'name', from: pa.name.value, to: na.name.value });
  if (pa.age?.value && na.age?.value && pa.age.value !== na.age.value) push('changed', { what: 'age', from: pa.age.value, to: na.age.value });

  // Jobs read out, picked or switched.
  if (!same(prev?.picks, next.picks) && next.picks?.length) {
    const home = na.area?.key;
    push('jobs_matched', { jobs: next.picks.map((id) => jobOf(ctx, id)).filter(Boolean).map((j) => jobBrief(j)), home: areaNames(home), skipped: (next.seenPicks || []).length + (next.declinedJobs || []).length });
  }
  if (next.jobId && next.jobId !== prev?.jobId) push(prev?.jobId ? 'job_switched' : 'job_picked', { job: jobBrief(jobOf(ctx, next.jobId)) });
  if ((next.declinedJobs || []).length > (prev?.declinedJobs || []).length) push('job_declined', { job: jobBrief(jobOf(ctx, next.declinedJobs.at(-1))) });

  // Must-haves: each one that got decided (pass or fail) on this turn, with its evidence.
  const job = jobOf(ctx, next.jobId);
  if (job) {
    const before = prev?.jobId === next.jobId ? evaluateMustHaves(structuredClone(prev), job).evidence : {};
    const after = evaluateMustHaves(structuredClone(next), job).evidence;
    for (const [key, e] of Object.entries(after)) {
      // Reported again when the evidence changes too (a corrected area moves the distance).
      if (e.pass === null || e.pass === undefined || (before[key]?.pass === e.pass && before[key]?.km === e.km && before[key]?.value === e.value)) continue;
      push('must', { key, pass: e.pass, preferred: !!e.preferred, ...(key === 'distance' ? { km: e.km, area: areaNames(e.area), max: job.max_km || 10 } : {}), ...(key === 'age' ? { value: e.value } : {}) });
    }
  }

  if (!same(pa.otherRoles, na.otherRoles) && na.otherRoles?.ok != null) push('other_roles', { ok: na.otherRoles.ok });
  if (!same(pa.terms, na.terms) && na.terms && na.terms.ok !== null) push('terms', { ok: na.terms.ok });
  if (!same(pa.pool, na.pool) && na.pool && na.pool.consent != null) push('pool', { consent: na.pool.consent });
  if ((na.otherQuestions?.length || 0) > (pa.otherQuestions?.length || 0)) push('question_flagged', {});
  for (const r of (next.review || []).filter((x) => !(prev?.review || []).includes(x))) push('review', { reason: r });
  if (next.human && !prev?.human) push('human', {});
  if (next.slot && !same(prev?.slot, next.slot)) push('slot', { slot: next.slot });
  if (next.step !== prev?.step && !next.done) push('step', { from: prev?.step || null, to: next.step });
  return out;
}

/** The scores and outcome at the end of a call (both computed by code in finalize). */
export function endEvents(sc, state) {
  const out = [];
  if (sc?.fit) out.push({ type: 'fit', data: { pct: sc.fit.pct, met: sc.fit.met, total: sc.fit.total, items: sc.fit.items.map((i) => ({ key: i.key, pass: i.pass, preferred: i.preferred })) } });
  if (sc?.intent) out.push({ type: 'intent', data: { pct: sc.intent.pct, met: sc.intent.met, total: sc.intent.total, signals: sc.intent.signals.map((s) => ({ key: s.key, met: s.met })) } });
  // A caller who wanted none of the jobs is "Wanted other work", never "Not fit" (CLAUDE.md).
  const outcome = state.general && !state.jobId ? 'other_work' : state.outcome;
  out.push({ type: 'outcome', data: { outcome, endReason: state.endReason || null, slot: state.slot || null } });
  return out;
}
