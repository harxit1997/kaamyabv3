// Hosted Postgres as the durable store (DATABASE_URL).
//
// The app keeps using SQLite (node:sqlite) as its fast, synchronous working copy. Postgres holds
// the copy that survives restarts and redeploys (Render's free tier wipes local files, SQLite
// included):
//   - at start, the last saved copy is read from Postgres into SQLite, before any seeding;
//   - every few seconds, if anything changed, the whole database is saved to Postgres in one row;
//   - on SIGTERM / SIGINT a last save runs before the process exits.
//
// Safety rules:
//   - Nothing is saved before Postgres was read, so a failed start can never overwrite good data.
//   - If DATABASE_URL is set but Postgres cannot be reached, the app refuses to start rather than
//     run on an empty database that would later be saved over the real one.
//   - Each start claims the row with its own owner id. An older instance still running (for example
//     during a redeploy) sees it has lost the claim and stops saving.
// Without DATABASE_URL none of this runs and the app uses only the SQLite file in DATA_DIR.

import { randomUUID } from 'node:crypto';

const TABLE = 'kaamyab_snapshot';

export const pgConfigured = () => Boolean(process.env.DATABASE_URL?.trim());

// Accept the string the way dashboards tend to copy it: `psql 'postgresql://…'`,
// `DATABASE_URL="postgresql://…"`, or with spaces or quotes around it. Returns null when there is no
// postgres:// or postgresql:// address in it. Never logs the value (it holds the password).
export function cleanDatabaseUrl(raw) {
  const m = String(raw || '').match(/postgres(?:ql)?:\/\/[^\s'"`]+/i);
  return m ? m[0] : null;
}

export function localTables(db) {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((r) => r.name);
}

const q = (name) => `"${String(name).replace(/"/g, '""')}"`;

// Every row of every table, as plain JSON.
export function snapshot(db) {
  const tables = {};
  for (const t of localTables(db)) tables[t] = db.prepare(`SELECT * FROM ${q(t)}`).all().map((r) => ({ ...r }));
  return { version: 1, tables };
}

// Replace the local data with a snapshot, in one transaction. Tables or columns the snapshot does
// not know (added by a newer version of the app) are left empty or take their defaults; tables or
// columns that no longer exist locally are skipped. Returns the number of rows written.
export function restoreInto(db, snap) {
  const have = new Set(localTables(db));
  let rows = 0;
  db.exec('BEGIN');
  try {
    for (const t of have) db.exec(`DELETE FROM ${q(t)}`);
    for (const [t, list] of Object.entries(snap?.tables || {})) {
      if (!have.has(t) || !Array.isArray(list) || list.length === 0) continue;
      const cols = new Set(db.prepare(`PRAGMA table_info(${q(t)})`).all().map((c) => c.name));
      const byShape = new Map();
      for (const r of list) {
        const keys = Object.keys(r).filter((k) => cols.has(k));
        const sig = keys.join('\u0001');
        if (!byShape.has(sig)) {
          byShape.set(sig, db.prepare(`INSERT INTO ${q(t)} (${keys.map(q).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`));
        }
        byShape.get(sig).run(...keys.map((k) => (r[k] === undefined ? null : r[k])));
        rows++;
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return rows;
}

const changeCount = (db) => Number(db.prepare('SELECT total_changes() AS n').get().n);

async function defaultPool(url) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 30_000 });
  pool.on('error', () => {}); // an idle client dropping is not fatal; the next query reconnects
  return pool;
}

export function createPgStore({
  db,
  url = process.env.DATABASE_URL?.trim(),
  makePool = defaultPool,
  intervalMs = 5_000,
  retries = 3,
  retryDelayMs = 2_000,
  log = console,
} = {}) {
  const owner = randomUUID();
  const state = { configured: Boolean(url), restored: false, restoredRows: 0, lastSavedAt: null, lastError: null, stopped: false };
  let pool = null;
  let saving = null;
  let lastChanges = -1;
  let timer = null;

  async function readOnce() {
    const clean = cleanDatabaseUrl(url);
    if (!clean) throw new Error('DATABASE_URL must contain an address starting with postgresql:// (check what was pasted)');
    pool ||= await makePool(clean);
    await pool.query(`CREATE TABLE IF NOT EXISTS ${TABLE} (
      id smallint PRIMARY KEY,
      saved_at timestamptz NOT NULL DEFAULT now(),
      owner text NOT NULL,
      data jsonb
    )`);
    const { rows } = await pool.query(`SELECT data FROM ${TABLE} WHERE id = 1`);
    if (rows[0]?.data) {
      state.restoredRows = restoreInto(db, rows[0].data);
      lastChanges = changeCount(db); // nothing new to save yet
    } else {
      lastChanges = -1; // empty Postgres: the first tick saves what is here (seeded or local data)
    }
    // Claim the row. A placeholder with no data means "nothing saved yet", never "empty database".
    await pool.query(
      `INSERT INTO ${TABLE} (id, owner, data) VALUES (1, $1, NULL)
       ON CONFLICT (id) DO UPDATE SET owner = EXCLUDED.owner`,
      [owner],
    );
    state.restored = true;
    return Boolean(rows[0]?.data);
  }

  // Read Postgres into SQLite. Throws if Postgres stays unreachable: the caller must not start.
  async function restore() {
    let lastErr;
    for (let i = 0; i <= retries; i++) {
      try {
        return await readOnce();
      } catch (e) {
        lastErr = e;
        state.lastError = e.message;
        if (i < retries) await new Promise((r) => setTimeout(r, retryDelayMs));
      }
    }
    throw new Error(`Postgres (DATABASE_URL) could not be read: ${lastErr?.message || lastErr}`);
  }

  // Save if anything changed (or always, with force). Never before restore succeeded.
  function save({ force = false } = {}) {
    if (!state.restored || state.stopped) return Promise.resolve(false);
    if (saving) return saving;
    const n = changeCount(db);
    if (!force && n === lastChanges) return Promise.resolve(false);
    const data = JSON.stringify(snapshot(db)); // synchronous, so the copy is consistent
    saving = pool
      .query(`UPDATE ${TABLE} SET data = $1::jsonb, saved_at = now() WHERE id = 1 AND owner = $2`, [data, owner])
      .then((r) => {
        if (r.rowCount === 0) {
          state.stopped = true;
          state.lastError = 'Another instance now owns the Postgres copy; this one stopped saving.';
          log.error?.(`[db] ${state.lastError}`);
          stop();
          return false;
        }
        lastChanges = n;
        state.lastSavedAt = Date.now();
        state.lastError = null;
        return true;
      })
      .catch((e) => {
        state.lastError = e.message;
        log.error?.(`[db] Saving to Postgres failed (will retry): ${e.message}`);
        return false;
      })
      .finally(() => {
        saving = null;
      });
    return saving;
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => { save(); }, intervalMs);
    timer.unref?.();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  async function close() {
    stop();
    if (saving) await saving;
    await save({ force: false });
    await pool?.end().catch(() => {});
  }

  const status = () => ({
    configured: state.configured,
    restored: state.restored,
    restoredRows: state.restoredRows,
    lastSavedAt: state.lastSavedAt,
    lastError: state.lastError,
    stopped: state.stopped,
  });

  return { restore, save, start, stop, close, status, owner };
}
