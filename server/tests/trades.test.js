// Kaamyab leads by kind of work: Skilled trades and Unskilled trades never mix.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { seedIfEmpty } from '../seed.js';
import * as net from '../network.js';

await seedIfEmpty({ quiet: true });
const ROLES = JSON.parse(readFileSync(new URL('../roles.json', import.meta.url), 'utf8'));
const isTrade = (k) => !!ROLES[k]?.trade;

test('unskilled trades list only everyday roles (watchman, cleaner, warehouse ...)', () => {
  const u = net.tradeLeads('quickstaff', { kind: 'unskilled' });
  assert.ok(u.trades.length > 0 && u.trades.every((x) => !isTrade(x.key)));
  assert.ok(u.trades.some((x) => x.key === 'security_guard') && u.trades.some((x) => x.key === 'housekeeping'));
  assert.ok(u.workers.length > 0);
  for (const w of u.workers) assert.ok(w.tradeKeys.length && w.tradeKeys.every((k) => !isTrade(k)));
});

test('kind skilled lists only trades (the screen shows every role; this is the filter)', () => {
  const k = net.tradeLeads('quickstaff', { kind: 'skilled' });
  assert.ok(k.trades.every((x) => isTrade(x.key)));
  for (const w of k.workers) assert.ok(w.tradeKeys.every(isTrade));
});

test('one filter works the same in both lists', () => {
  const all = net.tradeLeads('quickstaff', { kind: 'unskilled' }).workers;
  const guards = net.tradeLeads('quickstaff', { kind: 'unskilled', trade: 'security_guard' }).workers;
  assert.deepEqual(guards.map((w) => w.id).sort(), all.filter((w) => w.tradeKeys.includes('security_guard')).map((w) => w.id).sort());
});

test('trade workers: can be ticked only with an open job for their work, and not after a yes, a no or while calling', () => {
  const all = [...net.tradeLeads('quickstaff').workers, ...net.tradeLeads('quickstaff', { kind: 'unskilled' }).workers];
  assert.ok(all.length > 0);
  for (const w of all) {
    if (!w.jobId) assert.equal(w.canCall, false, `${w.name}: no open job for their work`);
    if (['accepted', 'declined', 'calling'].includes(w.call?.status)) assert.equal(w.canCall, false, `${w.name}: ${w.call.status}`);
    if (w.jobId && !w.call) assert.equal(w.canCall, true, `${w.name}: not called yet`);
  }
  assert.ok(all.some((w) => w.canCall), 'someone can be called');
  assert.ok(all.some((w) => w.call && !w.canCall), 'someone already called stays, and cannot be ticked');
});
