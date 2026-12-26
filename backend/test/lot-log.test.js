// Every lot enters the ward tonnage log, so the audit checks the lot that earns the credit
// (decisions.md D35, migration 012; weakness review item 1). SYNTHETIC data only.
import { describe, it, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { seedSynthetic, auditWindow } from '../src/syntheticData.js';
import { submitLot } from '../src/lots.js';
import { runAudit } from '../src/auditRun.js';
import { listCredits } from '../src/escrow.js';

const PARAMS = { n_wards: 8, n_days: 28, city_daily_total_t: 1000 };
const SEED = 11;

after(async () => {
  await pool.query(
    `TRUNCATE stub_payout_shares, stub_payouts, credit_events, credits, mrf_receipts, lots, photo_scans, audit_flags,
              ward_audit_scores, audit_runs, ward_tonnage_logs, wards RESTART IDENTITY CASCADE`
  );
  await pool.end();
});

async function withTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

let seq = 0;
async function insertLot(c, { weightKg = 250, scannedAt = '2026-07-10T04:30:00Z', logEntryId } = {}) {
  const w = await c.query(`INSERT INTO wards (ward_code, name) VALUES ($1, 'test ward (synthetic)') RETURNING id`, [`TEST-LW${++seq}`]);
  const { rows } = await c.query(
    `INSERT INTO lots (lot_code, ward_id, weight_kg, band, band_source, contamination_pct, scanned_at${logEntryId ? ', log_entry_id' : ''})
     VALUES ($1, $2, $3, 'clean', 'mock_rule_based', 5, $4${logEntryId ? ', $5' : ''}) RETURNING *`,
    [`TEST-LL${seq}`, w.rows[0].id, weightKg, scannedAt, ...(logEntryId ? [logEntryId] : [])]
  );
  return rows[0];
}

const logRow = async (c, id) =>
  (await c.query(`SELECT ward_id, entry_date::text, tonnage::float8, data_origin, is_injected_tamper FROM ward_tonnage_logs WHERE id = $1`, [id])).rows[0];

test('a new lot writes one trip row to its ward log: same ward, IST scan date, weight in tonnes', () =>
  withTx(async (c) => {
    await c.query(`SET LOCAL TIME ZONE 'UTC'`);
    const lot = await insertLot(c, { weightKg: 250, scannedAt: '2026-07-09T18:30:00Z' }); // 07-10 00:00 IST
    assert.ok(lot.log_entry_id);
    assert.deepEqual(await logRow(c, lot.log_entry_id), {
      ward_id: lot.ward_id, entry_date: '2026-07-10', tonnage: 0.25, data_origin: 'synthetic', is_injected_tamper: false,
    });
    const late = await insertLot(c, { weightKg: 1234.56, scannedAt: '2026-07-09T18:29:59Z' }); // 07-09 23:59 IST
    assert.deepEqual([(await logRow(c, late.log_entry_id)).entry_date, (await logRow(c, late.log_entry_id)).tonnage], ['2026-07-09', 1.235]);
  }));

test('the log link is set by the database and fixed: it cannot be supplied or edited', () =>
  withTx(async (c) => {
    const lot = await insertLot(c);
    await c.query('SAVEPOINT s');
    await assert.rejects(insertLot(c, { logEntryId: lot.log_entry_id }), /log_entry_id is set by the database/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    for (const set of ['log_entry_id = NULL', 'weight_kg = 999', 'ward_id = ward_id + 0 + 1', `scanned_at = scanned_at + interval '2 days'`]) {
      await assert.rejects(c.query(`UPDATE lots SET ${set} WHERE id = $1`, [lot.id]), /fixed at creation/, set);
      await c.query('ROLLBACK TO SAVEPOINT s');
    }
  }));

describe('the audit sees the lots (SYNTHETIC small city)', () => {
  let target;
  before(async () => {
    await seedSynthetic(pool, { seed: SEED, params: PARAMS, fresh: true });
    target = (await pool.query(`SELECT ward_code FROM wards ORDER BY ward_code LIMIT 1 OFFSET 3`)).rows[0].ward_code;
  });

  it('lots dated after the ward log do not move the audit window', async () => {
    const before = await auditWindow(pool);
    await submitLot(pool, { wardCode: target, weightKg: 100, contaminationPct: 5, scannedAt: '2026-09-15T10:00:00+05:30' });
    assert.deepEqual(await auditWindow(pool), before);
    assert.equal(before.end, '2026-08-02');
  });

  it('a clean audit flags nothing', async () => {
    assert.deepEqual((await runAudit(pool)).flaggedWards, []);
  });

  it('lots over-declared into one ward on one day are caught by the audit, and their credits held', async () => {
    // 30 lots of 10 t each on one day: a gross one-day spike in the ward's log, built only from lots.
    const at = '2026-07-20T10:00:00+05:30';
    const ids = [];
    for (let i = 0; i < 30; i += 1) {
      // Identical lots at the same time would be refused as duplicates (D46), so they are entered as different lots.
      ids.push((await submitLot(pool, { wardCode: target, weightKg: 10000, contaminationPct: 5, scannedAt: at, confirmDuplicate: true })).credit.id);
    }
    const n = await pool.query(
      `SELECT count(*)::int AS n FROM lots l JOIN ward_tonnage_logs t ON t.id = l.log_entry_id
       WHERE t.entry_date = '2026-07-20' AND l.id IN (SELECT lot_id FROM credits WHERE id = ANY($1))`, [ids]);
    assert.equal(n.rows[0].n, 30);
    const r = await runAudit(pool);
    assert.deepEqual(r.flaggedWards, [target]);
    const held = (await listCredits(pool)).filter((c) => ids.includes(c.id));
    assert.ok(held.every((c) => c.held), 'every lot credit in the flagged ward-day is held');
  });
});
