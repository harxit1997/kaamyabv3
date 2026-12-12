// Paste a listing: the rule parser fills the New job form from a pasted ad.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseListing } from '../agency.js';

test('a cafe waiter ad: role, area, pay, day shift, people, age', () => {
  const r = parseListing('Waiter needed for new cafe in Baner. 14000 per month, day shift 10 am to 8 pm, 26 days. 3 people. Age 20 to 35. Food provided.');
  assert.equal(r.role_key, 'waiter');
  assert.equal(r.area_key, 'baner');
  assert.equal(r.pay, 14000);
  assert.equal(r.shift_type, 'day');
  assert.equal(r.shift_start, '10:00');
  assert.equal(r.shift_end, '20:00');
  assert.equal(r.openings, 3);
  assert.equal(r.age_min, 20);
  assert.equal(r.age_max, 35);
});

test('security ad still reads as security guard; supervisor wins over guard', () => {
  assert.equal(parseListing('Security Guard required for residential society in Wakad. Salary 16500 per month. 12 hrs night duty, 26 days.').role_key, 'security_guard');
  assert.equal(parseListing('Security supervisor needed in Baner').role_key, 'security_supervisor');
});

test('kitchen helper is not read as cook; cook and chef are cook', () => {
  assert.equal(parseListing('Kitchen helper for hotel in Kothrud, 12000').role_key, 'kitchen_helper');
  assert.equal(parseListing('Need a cook for restaurant in Aundh, 18000 salary').role_key, 'cook');
});
