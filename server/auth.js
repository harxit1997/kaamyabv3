// Logins for the people who use Kaamyab:
//  - Admin (recruiter): email + password. One admin account from the environment, with demo
//    defaults so the app still starts with no .env.
//  - Worker (end user): mobile number + 4-digit one-time code, plus their name the first time.
//    Many workers cannot read well, so there is no password to remember. This prototype has no
//    SMS provider, so the code is returned to the screen ("demo code") instead of being texted.
//  - Shop (small business): the same mobile number + code, plus the shop name and area the first
//    time (server/shop.js). Its session subject is the shop's id.
//
// Sessions are random tokens in httpOnly cookies; only a SHA-256 hash of the token is stored.

import { createHash, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import * as store from './db.js';

const COOKIE = { admin: 'kb_admin', user: 'kb_user', shop: 'kb_shop' };
const SESSION_DAYS = { admin: 7, user: 60, shop: 30 };
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_TRIES = 5;

// ------------------------------------------------------------------ admin account

const DEFAULT_ADMIN_EMAIL = 'admin@quickstaff.in';
const DEFAULT_ADMIN_PASSWORD = 'kaamyab-admin';

export function adminAccount() {
  const email = (process.env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD;
  return { email, password, usingDefaults: !process.env.ADMIN_PASSWORD };
}

// Hash the configured password once at startup so comparisons are constant-time.
const SALT = randomBytes(16);
let adminHash = null;
const hashPassword = (pw) => scryptSync(String(pw), SALT, 32);

export function checkAdmin(email, password) {
  const acct = adminAccount();
  adminHash = adminHash || hashPassword(acct.password);
  const okEmail = String(email || '').trim().toLowerCase() === acct.email;
  const okPass = timingSafeEqual(hashPassword(password || ''), adminHash);
  return okEmail && okPass;
}

// Brute-force protection for the admin password: 5 wrong tries per IP locks login for 10 minutes.
const ADMIN_MAX_FAILS = 5;
const ADMIN_LOCK_MS = 10 * 60 * 1000;
const adminFails = new Map(); // ip -> { count, lockedUntil }

/** Returns minutes left on a lock, or 0 when this IP may try to log in. */
export function adminLockMinutes(ip) {
  const f = adminFails.get(ip);
  if (!f?.lockedUntil) return 0;
  const left = f.lockedUntil - Date.now();
  if (left <= 0) {
    adminFails.delete(ip);
    return 0;
  }
  return Math.ceil(left / 60000);
}

export function recordAdminAttempt(ip, success) {
  if (success) return adminFails.delete(ip);
  const f = adminFails.get(ip) || { count: 0, lockedUntil: 0 };
  f.count += 1;
  if (f.count >= ADMIN_MAX_FAILS) f.lockedUntil = Date.now() + ADMIN_LOCK_MS;
  adminFails.set(ip, f);
  return ADMIN_MAX_FAILS - f.count;
}

// ------------------------------------------------------------------ cookies and sessions

const sha = (s) => createHash('sha256').update(s).digest('hex');

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function setCookie(res, name, value, maxAgeSec) {
  const secure = process.env.COOKIE_SECURE === 'true' ? '; Secure' : '';
  res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`);
}

export function startSession(res, kind, subject) {
  const token = randomBytes(32).toString('hex');
  const days = SESSION_DAYS[kind];
  store.insertSession(sha(token), kind, subject, Date.now() + days * 86400000);
  setCookie(res, COOKIE[kind], token, days * 86400);
}

export function endSession(req, res, kind) {
  const token = parseCookies(req.headers.cookie)[COOKIE[kind]];
  if (token) store.deleteSession(sha(token));
  setCookie(res, COOKIE[kind], '', 0);
}

function sessionSubject(req, kind) {
  const token = parseCookies(req.headers.cookie)[COOKIE[kind]];
  if (!token) return null;
  return store.getSession(sha(token), kind)?.subject || null;
}

/** Attaches req.admin / req.user / req.shopId when the matching cookie holds a valid session. */
export function loadAuth(req, res, next) {
  req.shopId = sessionSubject(req, 'shop');
  req.admin = sessionSubject(req, 'admin') ? { email: adminAccount().email } : null;
  const uid = sessionSubject(req, 'user');
  req.user = uid ? store.getUser(uid) : null;
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.admin) return res.status(401).json({ error: 'Admin login required' });
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in' });
  next();
}

// ------------------------------------------------------------------ worker one-time codes

const otps = new Map(); // phone -> { code, expires, tries, sentAt }
export const OTP_RESEND_SECONDS = 30;

export function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

/** Step 1: the worker enters a mobile number. Returns whether they are new, and the demo code. */
export function startOtp(phone) {
  // One code per number every 30 seconds (an SMS costs money and can be abused).
  const prev = otps.get(phone);
  if (prev && Date.now() - prev.sentAt < OTP_RESEND_SECONDS * 1000) {
    const retryIn = Math.ceil((OTP_RESEND_SECONDS * 1000 - (Date.now() - prev.sentAt)) / 1000);
    throw Object.assign(new Error('wait'), { status: 429, retryIn });
  }
  const code = String(randomInt(1000, 10000));
  otps.set(phone, { code, expires: Date.now() + OTP_TTL_MS, tries: 0, sentAt: Date.now() });
  return { isNew: !store.getUserByPhone(phone), demoCode: code, resendIn: OTP_RESEND_SECONDS };
}

/** Step 2: check the code. Throws with a status on failure. */
export function verifyOtp(phone, code) {
  const entry = otps.get(phone);
  if (!entry || entry.expires < Date.now()) throw Object.assign(new Error('code_expired'), { status: 400 });
  entry.tries += 1;
  if (entry.tries > OTP_MAX_TRIES) {
    otps.delete(phone);
    throw Object.assign(new Error('too_many_tries'), { status: 429 });
  }
  if (String(code || '').trim() !== entry.code) throw Object.assign(new Error('wrong_code'), { status: 400 });
  otps.delete(phone);
}

/** Finds or creates the worker after a correct code. */
export function loginWorker({ phone, name, lang }) {
  let user = store.getUserByPhone(phone);
  if (!user) {
    const clean = String(name || '').trim().slice(0, 60);
    if (!clean) throw Object.assign(new Error('name_required'), { status: 400 });
    user = { id: randomUUID().slice(0, 12), name: clean, phone, lang: ['hi', 'mr', 'en'].includes(lang) ? lang : 'hi', created_at: Date.now() };
    store.insertUser(user);
  } else if (['hi', 'mr', 'en'].includes(lang) && lang !== user.lang) {
    store.updateUser(user.id, { lang });
    user = store.getUser(user.id);
  }
  return user;
}

export const publicUser = (u) => (u ? { id: u.id, name: u.name, phone: u.phone, lang: u.lang } : null);
