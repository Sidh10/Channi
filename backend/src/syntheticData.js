// Loads SYNTHETIC ward data into Postgres and injects demo tampering (decisions.md D5, D14, D18).
// Everything written here has data_origin = 'synthetic'; nothing is live MCD data.
import { callEngine, engineSourceHash } from './auditEngine.js';
import { withTransaction } from './db.js';
import { ValidationError } from './errors.js';

export const DEMO_SEED = 2026;
// Past windows seeded before the audit window so the own-history check has something to compare
// with (decisions.md D28, D29). SYNTHETIC: drift settings are the engine's HistoryParams defaults.
export const DEMO_HISTORY = Object.freeze({ n_windows: 6 });
// One audit window = 28 days (D12, D17); the default audit covers the latest one.
export const AUDIT_WINDOW_DAYS = 28;

const LOG_CHUNK = 20000;

// Everything the demo writes on top of the seeded wards and trip rows. Reset clears all of it.
export const ACTIVITY_TABLES =
  'market_reservations, stub_payout_shares, stub_payouts, credit_events, credits, mrf_receipts, spot_checks, lots, photo_scans, audit_flags, ward_audit_scores, audit_runs, '
  + 'cleanup_receipts, cleanup_credits, cleanup_lots';

async function insertLogs(client, wardIds, logs, { tamper = false } = {}) {
  let inserted = 0;
  for (let i = 0; i < logs.length; i += LOG_CHUNK) {
    const chunk = logs.slice(i, i + LOG_CHUNK);
    const { rowCount } = await client.query(
      `INSERT INTO ward_tonnage_logs (ward_id, entry_date, tonnage, data_origin, is_injected_tamper)
       SELECT w, d, t, 'synthetic', $4
       FROM unnest($1::int[], $2::date[], $3::numeric[]) AS x(w, d, t)`,
      [
        chunk.map((r) => {
          const id = wardIds.get(r.ward_code);
          if (id === undefined) throw new Error(`unknown ward_code ${r.ward_code} in engine output`);
          return id;
        }),
        chunk.map((r) => r.entry_date),
        chunk.map((r) => r.tonnage),
        tamper,
      ]
    );
    inserted += rowCount;
  }
  return inserted;
}

// Bulk insert of parallel columns, passed as Postgres array literals (much faster than letting
// node-pg serialise ~900k-element JS arrays). Values come from the engine, which validated them.
const COL_CHUNK = 100000;
async function insertColumns(client, wardIds, cols) {
  let inserted = 0;
  const n = cols.tonnage.length;
  if (cols.ward_code.length !== n || cols.entry_date.length !== n) throw new Error('history columns differ in length');
  for (let i = 0; i < n; i += COL_CHUNK) {
    const end = Math.min(n, i + COL_CHUNK);
    const w = new Array(end - i);
    for (let j = i; j < end; j++) {
      const id = wardIds.get(cols.ward_code[j]);
      if (id === undefined) throw new Error(`unknown ward_code ${cols.ward_code[j]} in engine history`);
      w[j - i] = id;
    }
    const { rowCount } = await client.query(
      `INSERT INTO ward_tonnage_logs (ward_id, entry_date, tonnage, data_origin, is_injected_tamper)
       SELECT w, d, t, 'synthetic', false
       FROM unnest($1::int[], $2::date[], $3::numeric[]) AS x(w, d, t)`,
      [`{${w.join(',')}}`, `{${cols.entry_date.slice(i, end).join(',')}}`, `{${cols.tonnage.slice(i, end).join(',')}}`]
    );
    inserted += rowCount;
  }
  return inserted;
}

// Fingerprint of the seeded data: an md5 over every ward and every trip row up to maxLogId, in id
// order, with every column the audit or the dashboard reads (D30). About 0.7 s for ~1M rows.
export async function seedFingerprint(db, maxLogId) {
  const { rows } = await db.query(
    `SELECT
       (SELECT md5(coalesce(string_agg(concat_ws('|', id, ward_code, name, zone, population, income_proxy,
                                                 sanitation_proxy, data_origin), ',' ORDER BY id), ''))
          FROM wards) AS wards_md5,
       (SELECT md5(coalesce(string_agg(concat_ws('|', id, ward_id, entry_date, tonnage, data_origin, is_injected_tamper),
                                       ',' ORDER BY id), ''))
          FROM ward_tonnage_logs WHERE id <= $1) AS logs_md5`,
    [maxLogId]
  );
  return rows[0];
}

// Records what the seed just loaded, so a later reset can restore it without regenerating (D30).
async function recordSeedState(client, { request, engineSha, windowLogs, historyLogs, dataNotice }) {
  const { rows } = await client.query('SELECT coalesce(max(id), 0)::bigint AS max FROM ward_tonnage_logs');
  const maxId = Number(rows[0].max);
  const fp = await seedFingerprint(client, maxId);
  await client.query(
    `INSERT INTO demo_seed_state (id, seed, request, engine_sha256, wards_md5, logs_md5, base_log_max_id,
                                  window_logs, history_logs, data_notice, seeded_at)
     VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, now())
     ON CONFLICT (id) DO UPDATE SET seed = EXCLUDED.seed, request = EXCLUDED.request,
       engine_sha256 = EXCLUDED.engine_sha256, wards_md5 = EXCLUDED.wards_md5, logs_md5 = EXCLUDED.logs_md5,
       base_log_max_id = EXCLUDED.base_log_max_id, window_logs = EXCLUDED.window_logs,
       history_logs = EXCLUDED.history_logs, data_notice = EXCLUDED.data_notice, seeded_at = EXCLUDED.seeded_at`,
    [request.seed, JSON.stringify(request), engineSha, fp.wards_md5, fp.logs_md5, maxId, windowLogs, historyLogs, dataNotice]
  );
}

// Seeds wards + trip logs from the engine's generator. Refuses to run on a non-empty ward table
// unless `fresh` is set, in which case all demo tables are truncated first (D9 allows a
// whole-database reset for demo reruns).
// With `history` (HistoryParams fields, e.g. DEMO_HISTORY), the windows before the audit window
// are seeded too. They are inserted AFTER the window's rows, so the window keeps ids 1..N.
export async function seedSynthetic(db, { seed = DEMO_SEED, params = {}, fresh = false, history = null } = {}) {
  const request = { seed, params };
  if (history) request.history = history;
  const [data, engineSha] = await Promise.all([callEngine('generate', request), engineSourceHash()]);
  if (!/SYNTHETIC/i.test(data.data_notice || '')) {
    throw new Error('engine generate output is missing its SYNTHETIC data notice');
  }
  return withTransaction(async (client) => {
    if (fresh) {
      await client.query(`TRUNCATE ${ACTIVITY_TABLES}, ward_tonnage_logs, wards RESTART IDENTITY CASCADE`);
    } else {
      const { rows } = await client.query('SELECT count(*)::int AS n FROM wards');
      if (rows[0].n > 0) throw new Error('wards already seeded; pass fresh to truncate and reseed');
    }
    const wards = await client.query(
      `INSERT INTO wards (ward_code, name, zone, population, income_proxy, sanitation_proxy, data_origin)
       SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::int[], $5::numeric[], $6::numeric[], $7::text[])
       RETURNING id, ward_code`,
      [
        data.wards.map((w) => w.ward_code),
        data.wards.map((w) => w.name),
        data.wards.map((w) => w.zone),
        data.wards.map((w) => w.population),
        data.wards.map((w) => w.income_proxy),
        data.wards.map((w) => w.sanitation_proxy),
        data.wards.map(() => 'synthetic'),
      ]
    );
    const wardIds = new Map(wards.rows.map((r) => [r.ward_code, r.id]));
    const logs = await insertLogs(client, wardIds, data.logs);
    const historyLogs = data.history ? await insertColumns(client, wardIds, data.history) : 0;
    await recordSeedState(client, { request, engineSha, windowLogs: logs, historyLogs, dataNotice: data.data_notice });
    return {
      seed, wards: wards.rowCount, logs, historyLogs, params: data.params, dataNotice: data.data_notice,
      history: data.history ? { params: data.history.params, periodStart: data.history.period_start, periodEnd: data.history.period_end } : null,
    };
  }, db);
}

// Demo beat 2: appends engine-generated phantom entries (rounded or fabricated) to one ward's log,
// marked is_injected_tamper = true as ground truth. The audit never reads that column.
export const INJECT_KINDS = ['round', 'fabricate', 'pad'];
export const INJECT_PLACEMENTS = ['spread', 'last_day'];

export async function injectTamper(db, { wardCode, kind, placement = 'spread', fraction, seed = DEMO_SEED }) {
  if (!INJECT_KINDS.includes(kind)) throw new ValidationError(`kind must be one of ${INJECT_KINDS.join(', ')}`);
  if (!INJECT_PLACEMENTS.includes(placement)) {
    throw new ValidationError(`placement must be one of ${INJECT_PLACEMENTS.join(', ')}`);
  }
  if (fraction !== undefined && !(typeof fraction === 'number' && fraction > 0 && fraction <= 1)) {
    throw new ValidationError('fraction must be a number in (0, 1]');
  }
  if (!Number.isSafeInteger(seed) || seed < 0) throw new ValidationError(`seed must be a non-negative integer (got ${seed})`);
  const ward = await db.query('SELECT id FROM wards WHERE ward_code = $1', [wardCode]);
  if (ward.rowCount === 0) throw new ValidationError(`unknown ward ${wardCode}`);
  // Only the current audit window: phantom entries land on its days and are sized from its rows,
  // never from the seeded past windows. Lot rows (D35) are left out, so the demo injection is sized
  // from and drawn like the ward's own trips whatever lots were scanned first (same 144 rows, D14).
  const win = await auditWindow(db);
  const logs = await db.query(
    `SELECT id AS entry_id, $2::text AS ward_code, to_char(entry_date, 'YYYY-MM-DD') AS entry_date,
            tonnage::float8 AS tonnage
     FROM ward_tonnage_logs t WHERE ward_id = $1 AND entry_date BETWEEN $3::date AND $4::date
       AND NOT EXISTS (SELECT 1 FROM lots l WHERE l.log_entry_id = t.id)
     ORDER BY id`,
    [ward.rows[0].id, wardCode, win.start, win.end]
  );
  if (logs.rowCount === 0) throw new ValidationError(`ward ${wardCode} has no entries in the audit window`);
  const request = { seed, ward_code: wardCode, kind, placement, logs: logs.rows, period_start: win.start, period_end: win.end };
  if (fraction !== undefined) request.fraction = fraction;
  const result = await callEngine('inject', request);
  const inserted = await withTransaction(
    (client) => insertLogs(client, new Map([[wardCode, ward.rows[0].id]]), result.entries, { tamper: true }),
    db
  );
  return { wardCode, inserted, dataNotice: result.data_notice, sizing: result.sizing, report: result.report };
}

// The latest AUDIT_WINDOW_DAYS days of the log (by entry date), plus the whole log's range.
// Rows written by lots (D35) don't set the range: a lot scanned after the ward log ends must not
// drag the window onto days that have only that lot. Lots inside the window are audited with it.
export async function auditWindow(db) {
  const { rows } = await db.query(
    `SELECT to_char(max(entry_date) - ($1::int - 1), 'YYYY-MM-DD') AS start,
            to_char(max(entry_date), 'YYYY-MM-DD') AS end,
            to_char(min(entry_date), 'YYYY-MM-DD') AS log_start
     FROM ward_tonnage_logs t
     WHERE NOT EXISTS (SELECT 1 FROM lots l WHERE l.log_entry_id = t.id)`,
    [AUDIT_WINDOW_DAYS]
  );
  const r = rows[0];
  if (!r.end) return { start: null, end: null, logStart: null };
  return { start: r.start < r.log_start ? r.log_start : r.start, end: r.end, logStart: r.log_start };
}
