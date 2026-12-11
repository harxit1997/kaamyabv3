// SQLite storage using Node's built-in node:sqlite (no native build step, so Docker builds are fast
// and reliable). Jobs and candidate interview state are stored as JSON columns.

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const DATA_DIR = resolve(process.env.DATA_DIR || './data');
mkdirSync(DATA_DIR, { recursive: true });

// Under `node --test` use an in-memory database so tests never touch real data.
const file = process.env.DB_FILE || (process.env.NODE_TEST_CONTEXT ? ':memory:' : join(DATA_DIR, 'kaamyab.db'));
export const db = new DatabaseSync(file);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'open',
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS candidates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    lang TEXT NOT NULL,
    job_id TEXT NOT NULL,
    status TEXT NOT NULL,
    slot TEXT,
    rematch_job_id TEXT,
    summary TEXT,
    note TEXT,
    retry_at TEXT,
    human_callback INTEGER NOT NULL DEFAULT 0,
    decision TEXT,
    decision_reason TEXT,
    applied_at INTEGER NOT NULL,
    called_at INTEGER,
    ended_at INTEGER,
    state TEXT,
    scorecard TEXT
  );
  CREATE TABLE IF NOT EXISTS turns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    candidate_id TEXT NOT NULL,
    speaker TEXT NOT NULL,
    step TEXT,
    text TEXT NOT NULL,
    text_en TEXT,
    confidence REAL,
    kind TEXT,
    ts INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS turns_by_candidate ON turns(candidate_id, id);
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    lang TEXT NOT NULL DEFAULT 'hi',
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    subject TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
`);
// Databases created before logins existed: add the link from an application to its worker.
try { db.exec('ALTER TABLE candidates ADD COLUMN user_id TEXT'); } catch { /* column already exists */ }
db.exec('CREATE INDEX IF NOT EXISTS candidates_by_user ON candidates(user_id)');
// What the Sarvam AI agent did on a turn (JSON, e.g. {"type":"understood","value":"yes"}), and phone-call attempts.
try { db.exec('ALTER TABLE turns ADD COLUMN agent TEXT'); } catch { /* column already exists */ }
try { db.exec('ALTER TABLE candidates ADD COLUMN phone_call TEXT'); } catch { /* column already exists */ }

// v3: agencies with one hiring line each, a worker profile per phone number, placements, network
// lead requests and a billing log (record only, nothing is charged).
db.exec(`
  CREATE TABLE IF NOT EXISTS agencies (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    hiring_number TEXT NOT NULL,
    recruiter TEXT,
    mobile TEXT,
    data TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workers (
    id TEXT PRIMARY KEY,
    phone TEXT NOT NULL UNIQUE,
    name TEXT,
    lang TEXT,
    area_key TEXT,
    roles TEXT,
    experience_years REAL,
    age INTEGER,
    aadhaar INTEGER,
    night_ok INTEGER,
    expected_pay INTEGER,
    join_key TEXT,
    travel_km INTEGER,
    consent INTEGER,
    consent_call_id TEXT,
    consent_at INTEGER,
    status TEXT NOT NULL DEFAULT 'available',
    intent_pct INTEGER,
    intent TEXT,
    last_active_at INTEGER,
    source TEXT,
    first_agency_id TEXT,
    referral_code TEXT UNIQUE,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS placements (
    id TEXT PRIMARY KEY,
    worker_id TEXT NOT NULL,
    candidate_id TEXT,
    job_id TEXT NOT NULL,
    agency_id TEXT NOT NULL,
    source TEXT,
    referred_by TEXT,
    lead_request_id TEXT,
    status TEXT NOT NULL DEFAULT 'working',
    joined_at INTEGER NOT NULL,
    day7_status TEXT,
    day7_at INTEGER,
    left_at INTEGER,
    note TEXT
  );
  CREATE INDEX IF NOT EXISTS placements_by_worker ON placements(worker_id, status);
  CREATE TABLE IF NOT EXISTS lead_requests (
    id TEXT PRIMARY KEY,
    agency_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    worker_id TEXT NOT NULL,
    candidate_id TEXT,
    network INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS billing_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agency_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    ref TEXT,
    amount INTEGER NOT NULL DEFAULT 0,
    at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS custom_roles (
    key TEXT PRIMARY KEY,
    agency_id TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS role_questions (
    id TEXT PRIMARY KEY,
    role_key TEXT NOT NULL,
    agency_id TEXT NOT NULL,
    question TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS line_stats (
    agency_id TEXT NOT NULL,
    job_id TEXT,
    day TEXT NOT NULL,
    hour INTEGER NOT NULL,
    channel TEXT NOT NULL,
    calls INTEGER NOT NULL DEFAULT 0,
    finished INTEGER NOT NULL DEFAULT 0,
    shortlisted INTEGER NOT NULL DEFAULT 0,
    joined INTEGER NOT NULL DEFAULT 0
  );
`);
// Databases made before added questions could be deleted.
try { db.exec('ALTER TABLE role_questions ADD COLUMN deleted_at INTEGER'); } catch { /* column already exists */ }
for (const col of ['worker_id TEXT', 'agency_id TEXT', 'channel TEXT', 'referred_by TEXT', 'lead_request_id TEXT', 'fit_pct INTEGER', 'intent_pct INTEGER']) {
  try { db.exec(`ALTER TABLE candidates ADD COLUMN ${col}`); } catch { /* column already exists */ }
}
db.exec('CREATE INDEX IF NOT EXISTS candidates_by_worker ON candidates(worker_id)');
// Skilled trades: what the worker said they do ("haircut, shave, beard"), from the call.
try { db.exec('ALTER TABLE workers ADD COLUMN skills TEXT'); } catch { /* column already exists */ }
// Skilled trades: level, own tools, last workplace, how they like to work (JSON).
try { db.exec('ALTER TABLE workers ADD COLUMN trade_info TEXT'); } catch { /* column already exists */ }
// The last confirm call's result on an application: { status, join, keepCalling, at, callId }.
try { db.exec('ALTER TABLE candidates ADD COLUMN availability TEXT'); } catch { /* column already exists */ }
// The worker's own words from the general profile ("driver", "4 years driving a tempo"), and the
// last availability check (lead calls): { status: 'available'|'not_available', at }.
for (const col of ['wanted_work TEXT', 'work_history TEXT', 'availability TEXT']) {
  try { db.exec(`ALTER TABLE workers ADD COLUMN ${col}`); } catch { /* column already exists */ }
}
// Confirm calls: Kaamyab calls a worker the agency selected, to check they applied and are still free.
db.exec(`
  CREATE TABLE IF NOT EXISTS confirm_calls (
    id TEXT PRIMARY KEY,
    agency_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    candidate_id TEXT NOT NULL,
    worker_id TEXT,
    phone TEXT,
    lang TEXT,
    status TEXT NOT NULL,
    mode TEXT,
    state TEXT,
    result TEXT,
    transcript TEXT,
    attempt_id TEXT,
    interaction_id TEXT,
    tries INTEGER NOT NULL DEFAULT 0,
    duration INTEGER,
    note TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS confirm_calls_by_job ON confirm_calls(job_id);
`);

const parse = (s) => (s ? JSON.parse(s) : null);

// ------------------------------------------------------------------ jobs

export function insertJob(job, createdAt = Date.now()) {
  const { status = 'open', ...data } = job;
  db.prepare('INSERT INTO jobs (id, status, data, created_at) VALUES (?, ?, ?, ?)').run(job.id, status, JSON.stringify(data), createdAt);
}

function rowToJob(r) {
  return r ? { ...parse(r.data), id: r.id, status: r.status, created_at: r.created_at } : null;
}

export function listJobs() {
  return db.prepare('SELECT * FROM jobs ORDER BY created_at ASC').all().map(rowToJob);
}

export function getJob(id) {
  return rowToJob(db.prepare('SELECT * FROM jobs WHERE id = ?').get(id));
}

export function jobCount() {
  return db.prepare('SELECT COUNT(*) AS n FROM jobs').get().n;
}

// ------------------------------------------------------------------ candidates

const CAND_COLS = ['user_id', 'name', 'phone', 'lang', 'job_id', 'status', 'slot', 'rematch_job_id', 'summary', 'note', 'retry_at', 'human_callback', 'decision', 'decision_reason', 'applied_at', 'called_at', 'ended_at', 'state', 'scorecard', 'phone_call', 'worker_id', 'agency_id', 'channel', 'referred_by', 'lead_request_id', 'fit_pct', 'intent_pct', 'availability'];

export function insertCandidate(c) {
  const cols = ['id', ...CAND_COLS];
  const row = { human_callback: 0, ...c };
  const vals = cols.map((k) => (k === 'state' || k === 'scorecard' ? (row[k] ? JSON.stringify(row[k]) : null) : row[k] ?? null));
  db.prepare(`INSERT INTO candidates (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...vals);
}

export function updateCandidate(id, patch) {
  const keys = Object.keys(patch).filter((k) => CAND_COLS.includes(k));
  if (!keys.length) return;
  const vals = keys.map((k) => (k === 'state' || k === 'scorecard' || k === 'phone_call' || k === 'availability' ? JSON.stringify(patch[k]) : patch[k] ?? null));
  db.prepare(`UPDATE candidates SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...vals, id);
}

function rowToCandidate(r) {
  return r ? { ...r, human_callback: !!r.human_callback, state: parse(r.state), scorecard: parse(r.scorecard), phone_call: parse(r.phone_call), availability: parse(r.availability) } : null;
}

export function getCandidate(id) {
  return rowToCandidate(db.prepare('SELECT * FROM candidates WHERE id = ?').get(id));
}

export function listCandidates() {
  return db.prepare('SELECT * FROM candidates ORDER BY applied_at DESC').all().map(rowToCandidate);
}

export function listCandidatesForUser(userId) {
  return db.prepare('SELECT * FROM candidates WHERE user_id = ? ORDER BY applied_at DESC').all(userId).map(rowToCandidate);
}

export function findApplication(userId, jobId) {
  return rowToCandidate(db.prepare('SELECT * FROM candidates WHERE user_id = ? AND job_id = ? ORDER BY applied_at DESC LIMIT 1').get(userId, jobId));
}

export function setJobStatus(id, status) {
  const row = db.prepare('SELECT data FROM jobs WHERE id = ?').get(id);
  const data = row ? JSON.parse(row.data) : {};
  // Remember when a job was closed, for the "Closed jobs" list.
  if (status === 'closed') data.closed_at = Date.now();
  else delete data.closed_at;
  db.prepare('UPDATE jobs SET status = ?, data = ? WHERE id = ?').run(status, JSON.stringify(data), id);
}

/** Merges a few fields into a job's data (for example when the agency last looked at its applications). */
export function patchJobData(id, patch) {
  const row = db.prepare('SELECT data FROM jobs WHERE id = ?').get(id);
  if (!row) return;
  db.prepare('UPDATE jobs SET data = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(row.data), ...patch }), id);
}

/** Every application that belongs to a job: applied to it, or rematched into it. */
export function listCandidatesForJob(jobId) {
  return db.prepare('SELECT * FROM candidates WHERE job_id = ? OR rematch_job_id = ? ORDER BY applied_at DESC').all(jobId, jobId).map(rowToCandidate);
}

// ------------------------------------------------------------------ users (workers)

export function insertUser(u) {
  db.prepare('INSERT INTO users (id, name, phone, lang, created_at) VALUES (?, ?, ?, ?, ?)').run(u.id, u.name, u.phone, u.lang, u.created_at ?? Date.now());
}
export const getUser = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
export const getUserByPhone = (phone) => db.prepare('SELECT * FROM users WHERE phone = ?').get(phone) || null;
export function updateUser(id, patch) {
  if (patch.lang) db.prepare('UPDATE users SET lang = ? WHERE id = ?').run(patch.lang, id);
  if (patch.name) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(patch.name, id);
}
export const userCount = () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n;

// ------------------------------------------------------------------ login sessions

export function insertSession(tokenHash, kind, subject, expiresAt) {
  db.prepare('INSERT INTO sessions (token_hash, kind, subject, expires_at) VALUES (?, ?, ?, ?)').run(tokenHash, kind, subject, expiresAt);
}
export function getSession(tokenHash, kind) {
  return db.prepare('SELECT * FROM sessions WHERE token_hash = ? AND kind = ? AND expires_at > ?').get(tokenHash, kind, Date.now()) || null;
}
export function deleteSession(tokenHash) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}
export function purgeExpiredSessions() {
  return db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now()).changes;
}

// ------------------------------------------------------------------ turns

export function insertTurn(candidateId, t, ts = Date.now()) {
  db.prepare('INSERT INTO turns (candidate_id, speaker, step, text, text_en, confidence, kind, ts, agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    candidateId, t.speaker, t.step ?? null, t.text, t.text_en ?? null, t.confidence ?? null, t.kind ?? null, ts, t.agent ? JSON.stringify(t.agent) : null,
  );
}

export function listTurns(candidateId) {
  return db.prepare('SELECT * FROM turns WHERE candidate_id = ? ORDER BY id ASC').all(candidateId).map((t) => ({ ...t, agent: parse(t.agent) }));
}
