// Usage limits for a public link: 20 live calls per IP per day, 200 per day in total, and Demo mode
// when the Sarvam credit is used up (HTTP 402). Over a limit a call still runs, in Demo mode.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLimiter, creditsAvailable, markCreditsExhausted, resetCredits } from '../limits.js';
import * as store from '../db.js';
import { seedIfEmpty } from '../seed.js';
import { applyToJob, answerCall, submitTurn, sessionView } from '../service.js';
import { loginWorker } from '../auth.js';

test('20 live calls per IP per day, then Demo mode for that IP only', () => {
  const lim = createLimiter({ config: () => ({ perIp: 20, daily: 200 }) });
  for (let i = 0; i < 20; i++) assert.equal(lim.take('1.1.1.1'), null);
  assert.equal(lim.take('1.1.1.1'), 'ip_limit');
  assert.equal(lim.take('2.2.2.2'), null, 'another IP is not affected');
});

test('the daily total cap applies to everyone', () => {
  const lim = createLimiter({ config: () => ({ perIp: 20, daily: 3 }) });
  assert.equal(lim.take('a'), null);
  assert.equal(lim.take('b'), null);
  assert.equal(lim.take('c'), null);
  assert.equal(lim.take('d'), 'daily_limit');
});

test('counts reset the next day (India time), and 0 means no limit', () => {
  let t = Date.parse('2026-11-30T18:00:00Z'); // 23:30 in India
  const lim = createLimiter({ config: () => ({ perIp: 1, daily: 0 }), now: () => t });
  assert.equal(lim.take('a'), null);
  assert.equal(lim.take('a'), 'ip_limit');
  t = Date.parse('2026-11-30T18:31:00Z'); // 00:01 next day in India
  assert.equal(lim.take('a'), null);
  const open = createLimiter({ config: () => ({ perIp: 0, daily: 0 }) });
  for (let i = 0; i < 500; i++) assert.equal(open.take('x'), null);
});

test('after a 402 the credit is paused for 30 minutes', () => {
  resetCredits();
  const now = Date.now();
  assert.equal(creditsAvailable(now), true);
  markCreditsExhausted(now);
  assert.equal(creditsAvailable(now + 60_000), false);
  assert.equal(creditsAvailable(now + 31 * 60_000), true);
  resetCredits();
});

test('a Demo-mode call is marked, and its turns use the rules only', async () => {
  await seedIfEmpty({ quiet: true });
  const user = loginWorker({ phone: '9000040001', name: 'Test Worker', lang: 'hi' });
  const id = applyToJob({ jobId: 'picker-hadapsar', user, lang: 'hi' });
  const v = answerCall(id, Date.now(), { demo: 'ip_limit' });
  assert.equal(v.demo, 'ip_limit');
  assert.equal(store.getCandidate(id).state.demo, 'ip_limit');
  // The server passes no AI options for a demo call; the interview still works on the rules.
  const t = await submitTurn(id, { text: 'हाँ जी', confidence: 1 });
  assert.equal(t.step, 'area');
  assert.equal(sessionView(id).demo, 'ip_limit', 'stays in Demo mode for the whole call');
});
