// The Jobs screen (long-term and short-term, new since last visit) and the Skilled trades leads.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as store from '../db.js';
import * as net from '../network.js';
import * as agency from '../agency.js';
import { seedIfEmpty, topUpDemo } from '../seed.js';

await seedIfEmpty({ quiet: true });

test('jobs board: open jobs split into long-term and short-term, closed apart', () => {
  const b = agency.jobsBoard('quickstaff');
  assert.ok(b.long.length > 0);
  for (const r of b.long) { assert.equal(r.term, 'long'); assert.equal(r.status, 'open'); }
  for (const r of b.short) assert.equal(r.term, 'short');
  for (const r of b.closed) assert.notEqual(r.status, 'open');
  // Another agency's jobs never show.
  assert.ok([...b.long, ...b.short, ...b.closed].every((r) => !r.id.startsWith('job-ss-')));
});

test('jobs board: opening a job\'s applications clears its "new" count', () => {
  const before = agency.jobsBoard('quickstaff').long.find((r) => r.id === 'job-214');
  assert.ok(before.newCalls > 0);
  agency.markSeen('quickstaff', 'job-214');
  const after = agency.jobsBoard('quickstaff').long.find((r) => r.id === 'job-214');
  assert.equal(after.newCalls, 0);
  assert.equal(agency.candidatesForJob('quickstaff', 'job-214').counts.new, 0);
});

test('jobs board: a short-term job shows its dates and how many said yes', () => {
  const b = agency.jobsBoard('quickstaff');
  const s = b.short[0];
  if (!s) return; // the seed has at least one; guard if it changes
  assert.ok(s.startDate);
  assert.equal(typeof s.startsIn, 'number');
  assert.ok(s.confirmed >= s.filled);
});

test('Kaamyab leads: one list with skilled and unskilled workers, each role marked', () => {
  const all = net.tradeLeads('quickstaff');
  assert.ok(all.trades.some((t) => t.key === 'barber' && t.skilled));
  assert.ok(all.trades.some((t) => t.key === 'security_guard' && !t.skilled));
  const skilled = net.tradeLeads('quickstaff', { kind: 'skilled' }).workers.length;
  const unskilled = net.tradeLeads('quickstaff', { kind: 'unskilled' }).workers.length;
  assert.ok(all.workers.length >= Math.max(skilled, unskilled) && all.workers.length <= skilled + unskilled);
});

test('skilled trades: masked names, no phone, only consenting available workers in a trade', () => {
  const { trades, workers } = net.tradeLeads('quickstaff', { kind: 'skilled' });
  assert.ok(trades.some((t) => t.key === 'barber' && t.count >= 2));
  assert.ok(workers.length >= 5);
  for (const w of workers) {
    assert.match(w.name, /^\S+ [A-Z]\.$/); // "Ramesh K."
    assert.equal(w.phone, undefined);
    assert.ok(w.tradeKeys.length > 0);
  }
  // Guards are not trades.
  assert.ok(!workers.some((w) => w.trade.includes('Security')));
  // A placed barber never shows.
  const b = net.workerByPhone('9822041760');
  net.updateWorker(b.id, { status: 'placed' });
  assert.ok(!net.tradeLeads('quickstaff').workers.some((w) => w.id === b.id));
  net.updateWorker(b.id, { status: 'available' });
  // Filter by trade.
  assert.ok(net.tradeLeads('quickstaff', { trade: 'cook' }).workers.every((w) => w.tradeKeys.includes('cook')));
});

test('skilled trades: the only check shown is that the worker called from their own phone', () => {
  const w = net.tradeLeads('quickstaff').workers.find((x) => x.name.startsWith('Salim'));
  assert.equal(w.phoneChecked, true);
  assert.equal(store.getJob('job-214').role_key, 'security_guard');
});

test('lead summary: one row per open job, most workers to call first', () => {
  const s = net.leadSummary('quickstaff');
  assert.ok(s.length > 0);
  for (let i = 1; i < s.length; i++) assert.ok(s[i - 1].own + s[i - 1].network >= s[i].own + s[i].network);
  for (const r of s) assert.equal(store.getJob(r.jobId).status, 'open');
});

test('skilled trades: the details an employer needs, and still no phone', () => {
  const w = net.tradeLeads('quickstaff').workers.find((x) => x.name.startsWith('Vinod'));
  assert.equal(w.level, 'head');
  assert.equal(w.tools, true);
  assert.equal(w.workType, 'per_job');
  assert.equal(w.payUnit, 'day');
  assert.equal(w.travelKm, 20);
  assert.ok(w.lastPlace);
  assert.equal(w.phone, undefined);
});

test('demo top-up: adds missing trade workers to an existing database, never twice, never changes one', () => {
  assert.equal(topUpDemo({ quiet: true }), 0); // a fresh seed already has them
  const w = net.workerByPhone('9822041761');
  store.db.prepare('DELETE FROM workers WHERE id = ?').run(w.id);
  const keep = net.workerByPhone('9822041762');
  net.updateWorker(keep.id, { expected_pay: 21000 });
  assert.equal(topUpDemo({ quiet: true }), 1);
  assert.ok(net.workerByPhone('9822041761'));
  assert.equal(net.workerByPhone('9822041762').expected_pay, 21000);
  assert.equal(topUpDemo({ quiet: true }), 0);
});
