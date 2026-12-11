// Kaamyab calling workers for an agency or a shop on the real line: call hours, missed calls and
// retries, failed dials. No real call is placed: placeCall is a fake.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seedIfEmpty } from '../seed.js';
import * as store from '../db.js';
import * as net from '../network.js';
import * as shops from '../shop.js';
import { buyContacts } from '../billing.js';
import { endPhone } from '../voice-line.js';
import * as lc from '../lead-calls.js';

await seedIfEmpty({ quiet: true });

process.env.SARVAM_VA_TOOL_KEY = 'test-tool-key-123';
process.env.PUBLIC_URL = 'https://kaamyab.example';
process.env.SARVAM_VA_AGENT_NUMBER = '+910000000000';

const HOUR = 3600000;
// 10:00 India time (04:30 UTC) on 11 Dec 2026.
const TEN_AM = Date.UTC(2026, 11, 11, 4, 30);

const shop = shops.createShop({ phone: '9811100077', name: 'Retry Cafe', areaKey: 'baner', owner: 'Asha' });
buyContacts(shop.id, 'c10');
const pick = shops.shopLeads(shop.id, 'unskilled').workers.slice(0, 4).map((w) => w.id);
shops.shopCalls(shop.id, { needed: 'today', groups: [{ role_key: 'housekeeping', pay: 14000, pay_unit: 'month', shift_start: '08:00', shift_end: '17:00', workerIds: pick }] });
const calls = store.listCandidates().filter((c) => c.agency_id === shop.id && c.lead_request_id);
const [a, b, c3, d] = calls.map((c) => c.id);

const dialled = [];
const ok = async ({ id }) => { dialled.push(id); return `att-${id}-${dialled.length}`; };
const refuse = (status) => async () => { throw Object.assign(new Error(status === 403 ? 'Number not allowed' : 'Sarvam down'), { status }); };

test('call hours: 9 am to 8 pm India time; outside them the next 9 am', () => {
  assert.equal(lc.inCallHours(TEN_AM), true);
  assert.equal(lc.inCallHours(TEN_AM - 2 * HOUR), false, '8 am');
  assert.equal(lc.inCallHours(TEN_AM + 10 * HOUR), false, '8 pm');
  assert.equal(lc.nextCallTime(TEN_AM), TEN_AM);
  assert.equal(lc.nextCallTime(TEN_AM - 2 * HOUR), TEN_AM - HOUR, 'same day 9 am');
  assert.equal(lc.nextCallTime(TEN_AM + 11 * HOUR), TEN_AM - HOUR + 24 * HOUR, 'next day 9 am');
});

test('a call asked for at night waits until 9 am, then rings', async () => {
  const night = TEN_AM + 12 * HOUR;
  const pc = await lc.ring(a, ok, night);
  assert.equal(pc.status, 'scheduled');
  assert.equal(dialled.length, 0);
  assert.deepEqual(lc.dueCalls(night), [], 'nothing rings at night');
  const morning = lc.nextCallTime(night);
  assert.ok(lc.dueCalls(morning).some((c) => c.id === a));
  await lc.retryDue(ok, morning);
  assert.ok(dialled.includes(a));
  assert.equal(store.getCandidate(a).phone_call.status, 'dialing');
});

test('not picked up: 3 tries, spaced out, then no answer (the agency can call again)', () => {
  let lr = lc.missed(a, TEN_AM);
  assert.equal(lr.tries, 1);
  assert.equal(lr.status, 'calling');
  let pc = store.getCandidate(a).phone_call;
  assert.equal(pc.status, 'no_answer');
  assert.equal(pc.next_try_at, TEN_AM + 4 * HOUR);
  lr = lc.missed(a, TEN_AM + 4 * HOUR);
  assert.equal(lr.tries, 2);
  assert.equal(store.getCandidate(a).phone_call.next_try_at, lc.nextCallTime(TEN_AM + 24 * HOUR));
  lr = lc.missed(a, TEN_AM + 24 * HOUR);
  assert.equal(lr.tries, 3);
  assert.equal(lr.status, 'no_answer');
  assert.equal(store.getCandidate(a).status, 'callback');
  assert.equal(store.getCandidate(a).phone_call.next_try_at, null);
  const row = shops.shopLeads(shop.id, 'unskilled').workers.find((w) => w.call?.candidateId === a);
  assert.equal(row.canCall, true, 'can be called again');
});

test('a number outside the allowed list is saved as not allowed, never retried', async () => {
  const pc = await lc.ring(b, refuse(403), TEN_AM);
  assert.equal(pc.status, 'not_allowed');
  assert.equal(pc.next_try_at, null);
  assert.equal(store.getCandidate(b).status, 'calling', 'can still be played as a demo');
  const row = shops.shopLeads(shop.id, 'unskilled').workers.find((w) => w.call?.candidateId === b);
  assert.equal(row.call.phone.status, 'not_allowed');
  assert.match(row.call.phone.error, /not allowed/);
});

test('a dial that fails is tried again after 30 minutes, and stops after 3', async () => {
  let pc = await lc.ring(c3, refuse(503), TEN_AM);
  assert.equal(pc.status, 'failed');
  assert.equal(pc.next_try_at, TEN_AM + 30 * 60000);
  await lc.ring(c3, refuse(503), TEN_AM + HOUR);
  pc = await lc.ring(c3, refuse(503), TEN_AM + 2 * HOUR);
  assert.equal(pc.fails, 3);
  assert.equal(pc.next_try_at, null);
  assert.equal(store.getCandidate(c3).status, 'callback');
  assert.equal(net.getLeadRequest(store.getCandidate(c3).lead_request_id).status, 'no_answer');
});

test('the end-of-call webhook for a call never answered counts as not picked up', async () => {
  await lc.ring(d, ok, TEN_AM);
  const out = endPhone({ interaction_id: 'int-missed-1', duration: 0, final_agent_variables: { call_id: d } }, TEN_AM + 60000);
  assert.equal(out.missed, true);
  assert.equal(net.getLeadRequest(store.getCandidate(d).lead_request_id).tries, 1);
  assert.equal(store.getCandidate(d).phone_call.status, 'no_answer');
});

test('a dial with no word back for 30 minutes counts as not picked up', async () => {
  const id = d;
  store.updateCandidate(id, { phone_call: { status: 'dialing', at: TEN_AM + 5 * HOUR } });
  assert.deepEqual(lc.stuckCalls(TEN_AM + 5 * HOUR + 10 * 60000).map((c) => c.id).filter((x) => x === id), []);
  await lc.retryDue(ok, TEN_AM + 5 * HOUR + 31 * 60000);
  assert.equal(net.getLeadRequest(store.getCandidate(id).lead_request_id).tries, 2);
});
