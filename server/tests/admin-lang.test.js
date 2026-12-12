// Agency screens in Hindi and Marathi, server side: with X-Admin-Lang (withLang here) the names and
// sentences the server builds come back in that language; keys the screens compare stay English;
// with no language set the output is English.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../db.js';
import * as net from '../network.js';
import * as agency from '../agency.js';
import { planView } from '../billing.js';
import { jobsOverview } from '../service.js';
import { seedIfEmpty } from '../seed.js';
import { withLang } from '../admin-lang.js';
import { tx, txStored } from '../admin-text.js';

await seedIfEmpty({ quiet: true });

const AG = 'quickstaff';
const DEV = /[ऀ-ॿ]/; // Devanagari
const JOB = 'job-214'; // Security guard, Wakad (seed-v3)

test('job names, shift and pay follow the admin language; status and term keys do not', () => {
  for (const lang of ['hi', 'mr']) {
    const board = withLang(lang, () => agency.jobsBoard(AG));
    const row = [...board.long, ...board.short, ...board.closed].find((r) => r.id === JOB);
    assert.match(row.role, DEV);
    assert.match(row.label, DEV);
    assert.match(row.pay, DEV);
    assert.ok(['open', 'closed'].includes(row.status));
    assert.ok(['long', 'short'].includes(row.term));

    const c = withLang(lang, () => agency.candidatesForJob(AG, JOB));
    assert.match(c.job.label, DEV);
    assert.match(c.job.shift, DEV);
    assert.deepEqual(Object.keys(c.tabs).sort(), ['callback', 'joined', 'new', 'not_fit', 'review', 'shortlisted']);
    const r = Object.values(c.tabs).flat().find((x) => !x.placement);
    assert.ok(r, 'a seeded caller for job 214');
    assert.ok(['fit', 'rematched', 'review', 'callback', 'calling', 'on_call', 'not_fit', undefined].includes(r.status));
    if (r.language) assert.match(r.language, lang === 'hi' ? /हिंदी|मराठी|अंग्रेज़ी/ : /हिंदी|मराठी|इंग्रजी/);
  }
});

test('the scorecard: must-have labels, intent reasons and slots in Hindi; worker answers untouched', () => {
  const cand = store.listCandidatesForJob(JOB).find((c) => c.scorecard?.must?.length && c.scorecard?.intent?.signals?.length);
  assert.ok(cand, 'a seeded scorecard for job 214');
  const en = agency.scorecard(AG, cand.id);
  const hi = withLang('hi', () => agency.scorecard(AG, cand.id));
  assert.match(hi.job.label, DEV);
  assert.ok(hi.must.some((m) => DEV.test(m.label)));
  assert.deepEqual(hi.must.map((m) => m.key), en.must.map((m) => m.key));
  assert.deepEqual(hi.must.map((m) => m.pass), en.must.map((m) => m.pass));
  assert.ok(hi.intent.signals.every((s) => DEV.test(s.why)));
  assert.deepEqual(hi.intent.signals.map((s) => s.met), en.intent.signals.map((s) => s.met));
  assert.equal(hi.status, en.status);
  assert.equal(hi.name, en.name);
  assert.deepEqual(hi.scorecard.answers, en.scorecard.answers);
  if (hi.job.slots.length) assert.match(hi.job.slots[0].label, DEV);
  assert.deepEqual(hi.job.slots.map((s) => s.value), en.job.slots.map((s) => s.value));
  // The stored scorecard itself is never changed.
  assert.deepEqual(store.getCandidate(cand.id).scorecard, cand.scorecard);
});

test('Today, All callers, plan and soft leads in Marathi; enum fields stay English', () => {
  const t = withLang('mr', () => agency.today(AG));
  for (const n of t.needs) {
    assert.ok(['human', 'review', 'leads', 'warning', 'plan'].includes(n.kind));
    assert.match(n.title, DEV);
    assert.match(n.action, DEV);
  }
  for (const j of t.jobs) assert.match(j.label, DEV);

  const callers = withLang('mr', () => agency.allCallers(AG));
  const ok = new Set(['Shortlisted', 'Needs review', 'Call back', 'Calling', 'On the call', 'Not fit', 'Joined']);
  for (const r of callers) assert.ok(ok.has(r.status) || !DEV.test(r.status), `status stays English: ${r.status}`);
  assert.ok(callers.some((r) => DEV.test(r.area || '')));
  assert.ok(callers.every((r) => !('channel' in r)), 'no "came from": the hiring line is the only way in');

  assert.equal(withLang('mr', () => planView(AG)).pack.key, planView(AG).pack.key);

  const leads = withLang('mr', () => net.softLeads(AG, JOB));
  for (const r of [...leads.own, ...leads.network]) {
    assert.match(r.fitDetail, DEV);
    assert.ok(['own', 'network'].includes(r.source));
  }
  const trades = withLang('hi', () => net.tradeLeads(AG));
  for (const tr of trades.trades) assert.match(tr.name, DEV);
});

test('no language set: English, the same as before', () => {
  const board = agency.jobsBoard(AG);
  const row = [...board.long, ...board.short, ...board.closed].find((r) => r.id === JOB);
  assert.equal(row.role, 'Security guard');
  assert.equal(row.pay, '₹16,500 a month');
  assert.doesNotMatch(JSON.stringify(agency.candidatesForJob(AG, JOB).job), DEV);
  assert.doesNotMatch(JSON.stringify(agency.today(AG).needs), DEV);
  const ov = withLang('hi', () => jobsOverview()).find((j) => j.id === JOB);
  assert.match(ov.role, DEV);
  assert.equal(ov.roleEn, 'Security guard');
  assert.equal(ov.roleKey, 'security_guard');
});

test('stored English phrases translate; unknown text and English pass through', () => {
  assert.equal(txStored('Shift answer unclear', 'en'), 'Shift answer unclear');
  assert.match(txStored('Shift answer unclear', 'hi'), DEV);
  assert.match(txStored('"Experience" answer unclear', 'mr'), /"Experience"/);
  assert.match(txStored('Expects ₹18,000, job pays ₹16,500', 'hi'), /₹18,000.*₹16,500/);
  assert.equal(txStored('Some free text from a model', 'hi'), 'Some free text from a model');
  assert.equal(tx('{failed} of {of} callers live too far', { failed: 5, of: 8 }, 'en'), '5 of 8 callers live too far');
});
