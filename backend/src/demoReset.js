// Demo reset (decisions.md D30). Restores the clean seed-2026 SYNTHETIC dataset in about a second
// instead of regenerating ~1M rows (about 14 s).
//
// The demo only ever ADDS to the seeded data: lots, credits, payouts, scans, audits, flags, and the
// injected trip rows, which always get ids after the seeded ones. So the fast path:
//   1. checks that the last full seed was the demo dataset from today's engine code;
//   2. truncates every demo-activity table (ids restart at 1, so "flag #1" stays true);
//   3. deletes trip rows after the seeded ones and rewinds the id sequence;
//   4. re-checks the md5 fingerprint of every ward and seeded trip row against the seed's.
// Any mismatch rolls back and falls through to the full reseed, so the result is the same either
// way: the clean dataset, or an error. Nothing here touches anything but the demo database.
import { pool, withTransaction } from './db.js';
import { engineSourceHash } from './auditEngine.js';
import { ACTIVITY_TABLES, DEMO_HISTORY, DEMO_SEED, seedFingerprint, seedSynthetic } from './syntheticData.js';

// The generate request the demo seeds with; the stored request must match it exactly.
export const DEMO_REQUEST = Object.freeze({ seed: DEMO_SEED, params: {}, history: DEMO_HISTORY });

class FastResetUnavailable extends Error {}

// JSONB reorders keys, so compare with keys sorted at every level.
const canonical = (v) => (Array.isArray(v) ? v.map(canonical)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v);
const sameRequest = (stored, wanted) => JSON.stringify(canonical(stored)) === JSON.stringify(canonical(wanted));

async function fastReset(db) {
  const engineSha = await engineSourceHash();
  return withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM demo_seed_state WHERE id = 1 FOR UPDATE');
    const state = rows[0];
    if (!state) throw new FastResetUnavailable('no record of a previous seed');
    if (!sameRequest(state.request, DEMO_REQUEST)) throw new FastResetUnavailable('last seed was not the demo dataset');
    if (state.engine_sha256 !== engineSha) throw new FastResetUnavailable('audit engine code changed since the last seed');

    await client.query(`TRUNCATE ${ACTIVITY_TABLES} RESTART IDENTITY CASCADE`);
    const maxId = Number(state.base_log_max_id);
    const del = await client.query('DELETE FROM ward_tonnage_logs WHERE id > $1', [maxId]);
    await client.query(
      `SELECT setval(pg_get_serial_sequence('ward_tonnage_logs', 'id'), $1, $2)`,
      [Math.max(maxId, 1), maxId > 0]
    );
    const fp = await seedFingerprint(client, maxId);
    if (fp.wards_md5 !== state.wards_md5 || fp.logs_md5 !== state.logs_md5) {
      throw new FastResetUnavailable('seeded wards or trip rows differ from the recorded seed');
    }
    return {
      wards: null, // filled below from the table, outside the hot path
      logs: state.window_logs,
      historyLogs: state.history_logs,
      seed: Number(state.seed),
      dataNotice: state.data_notice,
      removedRows: del.rowCount,
    };
  }, db);
}

// Returns { mode: 'fast' | 'full', fallbackReason?, seconds, wards, logs, historyLogs, seed, dataNotice }.
// { full: true } skips the fast path (e.g. after changing the generator by hand).
export async function resetDemo(db = pool, { full = false } = {}) {
  const started = Date.now();
  let fallbackReason = full ? 'full reset requested' : null;
  if (!full) {
    try {
      const r = await fastReset(db);
      const { rows } = await db.query('SELECT count(*)::int AS n FROM wards');
      return { mode: 'fast', seconds: (Date.now() - started) / 1000, ...r, wards: rows[0].n };
    } catch (err) {
      if (!(err instanceof FastResetUnavailable)) throw err;
      fallbackReason = err.message;
    }
  }
  const r = await seedSynthetic(db, { ...DEMO_REQUEST, fresh: true });
  return {
    mode: 'full',
    fallbackReason,
    seconds: (Date.now() - started) / 1000,
    wards: r.wards,
    logs: r.logs,
    historyLogs: r.historyLogs,
    seed: r.seed,
    dataNotice: r.dataNotice,
  };
}
