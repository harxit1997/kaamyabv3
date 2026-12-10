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

test('skilled trades stay the default and list only trades', () => {
  const k = net.tradeLeads('quickstaff');
  assert.ok(k.trades.every((x) => isTrade(x.key)));
  for (const w of k.workers) assert.ok(w.tradeKeys.every(isTrade));
});

test('one filter works the same in both lists', () => {
  const all = net.tradeLeads('quickstaff', { kind: 'unskilled' }).workers;
  const guards = net.tradeLeads('quickstaff', { kind: 'unskilled', trade: 'security_guard' }).workers;
  assert.deepEqual(guards.map((w) => w.id).sort(), all.filter((w) => w.tradeKeys.includes('security_guard')).map((w) => w.id).sort());
});
