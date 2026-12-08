import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createPgStore, snapshot, restoreInto, cleanDatabaseUrl } from '../pg-store.js';

const quiet = { error() {}, log() {} };

function makeDb(extraCol = false) {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE jobs (id TEXT PRIMARY KEY, title TEXT, pay INTEGER${extraCol ? ", note TEXT DEFAULT 'new'" : ''})`);
  db.exec('CREATE TABLE turns (id INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT, text TEXT)');
  return db;
}

// A tiny stand-in for one Postgres table, shared by every "instance" that uses it.
function fakePostgres() {
  const pg = { row: null, queries: 0, down: false };
  pg.makePool = async () => ({
    async query(sql, params = []) {
      if (pg.down) throw new Error('connect ECONNREFUSED');
      pg.queries++;
      if (/^CREATE TABLE/.test(sql.trim())) return { rows: [], rowCount: 0 };
      if (/^SELECT data/.test(sql.trim())) return { rows: pg.row ? [{ data: pg.row.data == null ? null : JSON.parse(pg.row.data) }] : [], rowCount: pg.row ? 1 : 0 };
      if (/^INSERT INTO/.test(sql.trim())) {
        if (pg.row) pg.row.owner = params[0];
        else pg.row = { owner: params[0], data: null };
        return { rows: [], rowCount: 1 };
      }
      if (/^UPDATE/.test(sql.trim())) {
        if (!pg.row || pg.row.owner !== params[1]) return { rows: [], rowCount: 0 };
        pg.row.data = params[0];
        return { rows: [], rowCount: 1 };
      }
      throw new Error(`unexpected SQL: ${sql}`);
    },
    async end() {},
  });
  return pg;
}

const store = (db, pg, extra = {}) => createPgStore({ db, url: 'postgres://fake', makePool: pg.makePool, retryDelayMs: 0, log: quiet, ...extra });

test('a snapshot restores into a fresh database row for row', () => {
  const a = makeDb();
  a.prepare('INSERT INTO jobs VALUES (?, ?, ?)').run('job-214', 'Security guard', 16500);
  a.prepare('INSERT INTO turns (job, text) VALUES (?, ?)').run('job-214', 'नमस्ते');
  const b = makeDb();
  b.prepare('INSERT INTO jobs VALUES (?, ?, ?)').run('stale', 'old', 1);
  assert.equal(restoreInto(b, JSON.parse(JSON.stringify(snapshot(a)))), 2);
  assert.deepEqual(snapshot(b), snapshot(a));
});

test('restore skips columns that no longer exist and lets new columns take their default', () => {
  const old = { version: 1, tables: { jobs: [{ id: 'j1', title: 'Picker', pay: 15000, removed_col: 'x' }], gone_table: [{ a: 1 }] } };
  const db = makeDb(true);
  restoreInto(db, old);
  assert.deepEqual({ ...db.prepare('SELECT * FROM jobs').get() }, { id: 'j1', title: 'Picker', pay: 15000, note: 'new' });
});

test('empty Postgres: local data is kept and saved on the first save; no change means no second write', async () => {
  const pg = fakePostgres();
  const db = makeDb();
  db.prepare('INSERT INTO jobs VALUES (?, ?, ?)').run('job-214', 'Security guard', 16500);
  const s = store(db, pg);
  assert.equal(await s.restore(), false);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM jobs').get().n, 1);
  assert.equal(await s.save(), true);
  assert.equal(JSON.parse(pg.row.data).tables.jobs[0].id, 'job-214');
  assert.equal(await s.save(), false);
  db.prepare('INSERT INTO turns (job, text) VALUES (?, ?)').run('job-214', 'hello');
  assert.equal(await s.save(), true);
});

test('saved data comes back after a restart (Render wiped the local file)', async () => {
  const pg = fakePostgres();
  const first = makeDb();
  const s1 = store(first, pg);
  await s1.restore();
  first.prepare('INSERT INTO jobs VALUES (?, ?, ?)').run('job-218', 'Housekeeping', 14000);
  await s1.save();

  const fresh = makeDb(); // the redeploy starts with an empty disk
  const s2 = store(fresh, pg);
  assert.equal(await s2.restore(), true);
  assert.equal(fresh.prepare('SELECT title FROM jobs WHERE id = ?').get('job-218').title, 'Housekeeping');
  assert.equal(await s2.save(), false, 'nothing changed since the restore');
});

test('nothing is ever saved before Postgres was read', async () => {
  const pg = fakePostgres();
  const s = store(makeDb(), pg);
  assert.equal(await s.save({ force: true }), false);
  assert.equal(pg.queries, 0);
});

test('unreachable Postgres: restore throws (so the app does not start) and save stays a no-op', async () => {
  const pg = fakePostgres();
  pg.row = { owner: 'someone', data: JSON.stringify({ version: 1, tables: { jobs: [{ id: 'keep', title: 'x', pay: 1 }] } }) };
  pg.down = true;
  const s = store(makeDb(), pg, { retries: 2 });
  await assert.rejects(s.restore(), /could not be read/);
  assert.equal(await s.save({ force: true }), false);
  assert.equal(JSON.parse(pg.row.data).tables.jobs[0].id, 'keep', 'the saved copy is untouched');
});

test('a newer instance takes over: the old one stops saving instead of overwriting', async () => {
  const pg = fakePostgres();
  const oldDb = makeDb();
  const old = store(oldDb, pg);
  await old.restore();
  oldDb.prepare('INSERT INTO jobs VALUES (?, ?, ?)').run('j1', 'Guard', 1);
  await old.save();

  const newDb = makeDb();
  const next = store(newDb, pg);
  await next.restore();
  newDb.prepare('INSERT INTO jobs VALUES (?, ?, ?)').run('j2', 'Picker', 2);
  await next.save();

  oldDb.prepare('INSERT INTO jobs VALUES (?, ?, ?)').run('j3', 'Late write', 3);
  assert.equal(await old.save(), false);
  assert.equal(old.status().stopped, true);
  assert.deepEqual(JSON.parse(pg.row.data).tables.jobs.map((j) => j.id), ['j1', 'j2']);
});

test('a failed save is reported and retried on the next tick', async () => {
  const pg = fakePostgres();
  const db = makeDb();
  const s = store(db, pg);
  await s.restore();
  pg.down = true;
  assert.equal(await s.save(), false);
  assert.match(s.status().lastError, /ECONNREFUSED/);
  pg.down = false;
  assert.equal(await s.save(), true);
  assert.equal(s.status().lastError, null);
});

test('a pasted connection string is cleaned up, and junk is refused without echoing it', async () => {
  const u = 'postgresql://u:p@ep-x.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require';
  assert.equal(cleanDatabaseUrl(u), u);
  assert.equal(cleanDatabaseUrl(`psql '${u}'`), u);
  assert.equal(cleanDatabaseUrl(`DATABASE_URL="${u}"`), u);
  assert.equal(cleanDatabaseUrl(`  ${u}
`), u);
  assert.equal(cleanDatabaseUrl('neondb_owner:secret@host/db'), null);
  const pg = fakePostgres();
  const s = createPgStore({ db: makeDb(), url: 'secret-junk', makePool: pg.makePool, retries: 0, retryDelayMs: 0, log: quiet });
  await assert.rejects(s.restore(), (e) => /postgresql:\/\//.test(e.message) && !e.message.includes('secret-junk'));
});
