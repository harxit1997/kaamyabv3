import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminLockMinutes, recordAdminAttempt, checkAdmin, adminAccount, loginWorker, normalizePhone, parseCookies, startOtp, verifyOtp } from '../auth.js';
import * as store from '../db.js';

test('mobile numbers are normalised to 10 Indian digits', () => {
  assert.equal(normalizePhone('98765 43210'), '9876543210');
  assert.equal(normalizePhone('+91 98765-43210'), '9876543210');
  assert.equal(normalizePhone('09876543210'), '9876543210');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(normalizePhone('1234567890'), null, 'Indian mobiles start with 6-9');
});

test('admin login checks email and password', () => {
  const { email, password } = adminAccount();
  assert.ok(checkAdmin(email, password));
  assert.ok(checkAdmin(email.toUpperCase(), password), 'email is case-insensitive');
  assert.ok(!checkAdmin(email, 'wrong'));
  assert.ok(!checkAdmin('someone@else.in', password));
  assert.ok(!checkAdmin(undefined, undefined));
});

test('worker one-time code: wrong code fails, right code logs in and creates the worker once', () => {
  const phone = '9000000001';
  const { isNew, demoCode } = startOtp(phone);
  assert.equal(isNew, true);
  assert.throws(() => verifyOtp(phone, '0000' === demoCode ? '1111' : '0000'), /wrong_code/);
  verifyOtp(phone, demoCode);
  assert.throws(() => verifyOtp(phone, demoCode), /code_expired/, 'a code works only once');
  assert.throws(() => loginWorker({ phone }), /name_required/, 'a new worker must give a name');
  const u = loginWorker({ phone, name: 'Sita Pawar', lang: 'mr' });
  assert.equal(u.lang, 'mr');
  assert.equal(startOtp(phone).isNew, false);
  const again = loginWorker({ phone, lang: 'hi' });
  assert.equal(again.id, u.id);
  assert.equal(again.lang, 'hi', 'language choice is remembered');
  assert.equal(store.getUserByPhone(phone).name, 'Sita Pawar');
});

test('a new code cannot be requested again within 30 seconds', () => {
  const phone = '9000000003';
  startOtp(phone);
  assert.throws(() => startOtp(phone), (e) => e.message === 'wait' && e.retryIn > 0 && e.retryIn <= 30);
});

test('admin login locks after 5 wrong passwords from the same IP', () => {
  const ip = '10.0.0.9';
  assert.equal(adminLockMinutes(ip), 0);
  for (let i = 0; i < 4; i++) recordAdminAttempt(ip, false);
  assert.equal(adminLockMinutes(ip), 0, 'still allowed after 4 failures');
  recordAdminAttempt(ip, false);
  assert.ok(adminLockMinutes(ip) >= 9, 'locked for about 10 minutes');
  assert.equal(adminLockMinutes('10.0.0.10'), 0, 'other IPs are not affected');
});

test('too many wrong codes locks the code', () => {
  const phone = '9000000002';
  startOtp(phone);
  for (let i = 0; i < 5; i++) assert.throws(() => verifyOtp(phone, 'x'));
  assert.throws(() => verifyOtp(phone, 'x'), /too_many_tries/);
});

test('cookie parsing', () => {
  assert.deepEqual(parseCookies('a=1; kb_user=abc%20d'), { a: '1', kb_user: 'abc d' });
});
