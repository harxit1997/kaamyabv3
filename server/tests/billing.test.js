// Packs and the monthly bill, and the numbers on the agency's Today screen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedIfEmpty } from '../seed.js';
import * as store from '../db.js';
import * as net from '../network.js';
import { PACKS, computeBill, periodOf, weightOf, fitWarning, planView, choosePack, DAY } from '../billing.js';
import { today, interviewAt, istHour, allCallers } from '../agency.js';

await seedIfEmpty({ quiet: true });

test('packs: price per shortlisted candidate goes down as the pack grows, with 3 calls per candidate', () => {
  assert.equal(PACKS.starter.price / PACKS.starter.candidates, 2999 / 30);
  assert.ok(PACKS.growth.price / PACKS.growth.candidates < PACKS.starter.price / PACKS.starter.candidates);
  assert.ok(PACKS.pro.price / PACKS.pro.candidates < PACKS.growth.price / PACKS.growth.candidates);
  assert.equal(PACKS.growth.calls, 300);
  assert.equal(PACKS.pro.calls, 750);
  assert.equal(PACKS.trial.price, 0);
  assert.equal(PACKS.trial.candidates, 5);
});

test('bill: inside the pack costs only the pack price', () => {
  const b = computeBill({ pack: 'growth', shortlisted: 40, calls: 120 });
  assert.equal(b.left, 60);
  assert.equal(b.callsLeft, 180);
  assert.equal(b.extra, 0);
  assert.equal(b.total, 8999);
  assert.equal(b.over, false);
});

test('bill: past the pack, ₹100 per extra candidate and ₹25 per extra call', () => {
  const b = computeBill({ pack: 'starter', shortlisted: 33, calls: 110 });
  assert.equal(b.extraCandidates, 3);
  assert.equal(b.extraCalls, 10);
  assert.equal(b.extra, 3 * 100 + 10 * 25);
  assert.equal(b.total, 2999 + 550);
  assert.equal(b.over, true);
});

test('bill: unused candidates carry over (at most one pack), with their calls; never from the trial', () => {
  const b = computeBill({ pack: 'starter', carried: 12, shortlisted: 35, calls: 120 });
  assert.equal(b.allowance, 42);
  assert.equal(b.callsAllowed, 100 + 36);
  assert.equal(b.left, 7);
  assert.equal(b.extra, 0);
  assert.equal(computeBill({ pack: 'starter', carried: 500 }).allowance, 60, 'carry-over capped at one pack');
  assert.equal(computeBill({ pack: 'trial', carried: 10 }).allowance, 5);
});

test('period: 30-day cycles counted from the day the pack started', () => {
  const since = Date.UTC(2026, 0, 1);
  assert.equal(periodOf(since, since + 5 * DAY).index, 0);
  const p = periodOf(since, since + 31 * DAY);
  assert.equal(p.index, 1);
  assert.equal(p.start, since + 30 * DAY);
  assert.equal(p.end, since + 60 * DAY);
});

test('a Kaamyab network candidate counts as 2; your own callers count as 1', () => {
  assert.equal(weightOf({}, null), 1);
  assert.equal(weightOf({}, { network: false }), 1);
  assert.equal(weightOf({}, { network: true }), 2);
});

test('fit warning: names the must-have most callers fail, only when fewer than 1 in 3 pass', () => {
  const done = (status, failed = []) => ({ status, state: { done: true, failed } });
  const many = [done('fit'), ...Array.from({ length: 6 }, () => done('not_fit', ['distance'])), done('not_fit', ['age'])];
  assert.deepEqual(fitWarning(many), { must: 'distance', failed: 6, of: 8, passed: 1 });
  assert.equal(fitWarning(many.slice(0, 4)), null, 'too few calls to say');
  const fine = [done('fit'), done('fit'), done('fit'), done('not_fit', ['distance']), done('not_fit', ['distance']), done('not_fit', ['distance'])];
  assert.equal(fitWarning(fine), null);
});

test('the free trial does not renew: usage counts from the day it started', () => {
  const before = net.getAgency('quickstaff').plan || null;
  const now = Date.now();
  const since = now - 90 * DAY;
  net.updateAgency('quickstaff', { plan: { pack: 'trial', since } });
  const v = planView('quickstaff', now);
  assert.equal(v.period.start, since, 'counts from the start, not the last 30 days');
  assert.ok(v.period.end > now);
  net.updateAgency('quickstaff', { plan: before });
});

test('choosing a pack starts a new period and is logged (no payment taken)', () => {
  const now = Date.now();
  const v = choosePack('quickstaff', 'growth', now);
  assert.equal(v.pack.key, 'growth');
  assert.equal(v.period.start, now);
  assert.equal(v.bill.allowance, 100);
  assert.throws(() => choosePack('quickstaff', 'gold', now), /Unknown pack/);
  assert.equal(planView('quickstaff', now).pack.key, 'growth');
  const logged = store.db.prepare("SELECT * FROM billing_events WHERE agency_id = 'quickstaff' AND kind = 'pack_chosen' AND at = ?").get(now);
  assert.equal(logged.amount, 8999);
});

test('interview date: a booked "wed 11:00" is the next Wednesday at 11 am, India time', () => {
  const booked = Date.UTC(2026, 11, 7, 6, 0); // Mon 7 Dec, 11:30 IST
  const at = interviewAt('wed 11:00', booked);
  assert.equal(new Date(at).toISOString(), '2026-12-09T05:30:00.000Z');
  assert.equal(istHour(at), 11);
  const sameDayLater = interviewAt('mon 15:00', booked);
  assert.equal(new Date(sameDayLater).toISOString(), '2026-12-07T09:30:00.000Z', 'later the same day');
  assert.equal(interviewAt('xyz', booked), null);
});

test('Today: real numbers only, with this week against last week, open jobs against openings, and the pack', () => {
  const d = today('quickstaff');
  for (const k of ['calls', 'callsPrev', 'afterHours', 'shortlisted', 'interviews', 'joined', 'openings', 'filled']) assert.equal(typeof d.stats[k], 'number', k);
  assert.ok(d.stats.afterHours <= d.stats.calls);
  assert.ok(d.jobs.every((j) => j.filled <= j.openings || j.openings === 0));
  assert.ok(d.plan.name);
  assert.equal(d.hourly, undefined, 'no seeded hourly aggregates');
  assert.ok(d.needs.every((n) => n.kind !== 'day7'), 'no day-7 check-in tasks');
});

test('All callers: every call across jobs, newest first, including calls with no job', () => {
  const list = allCallers('quickstaff');
  assert.ok(list.length > 0);
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].at >= list[i].at);
  assert.ok(list.every((r) => !('phone' in r)), 'the list never shows phone numbers');
});
