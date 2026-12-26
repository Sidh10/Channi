// Fast demo reset (decisions.md D30) on the full SYNTHETIC demo dataset in the test database.
// Slow file (~1 min): it seeds ~1M rows up to three times, because the fallbacks are the point.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { resetDemo } from '../src/demoReset.js';
import { injectTamper } from '../src/syntheticData.js';
import { runAudit } from '../src/auditRun.js';
import { submitLot } from '../src/lots.js';

const DEMO_START = '2026-08-02T10:00:00+05:30';
const count = async (table) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
const scores = async () => (await pool.query(
  `SELECT w.ward_code, s.confidence_score::text, s.flagged FROM ward_audit_scores s JOIN wards w ON w.id = s.ward_id
   ORDER BY w.ward_code`)).rows;

let clean;

before(async () => {
  const r = await resetDemo(pool, { full: true });
  assert.equal(r.mode, 'full');
  assert.deepEqual([r.wards, r.logs, r.historyLogs, r.seed], [40, 147206, 883865, 2026]);
  await runAudit(pool, {});
  clean = await scores();
});

after(async () => {
  await pool.query(
    `TRUNCATE stub_payout_shares, stub_payouts, credit_events, credits, lots, photo_scans, audit_flags, ward_audit_scores, audit_runs,
              ward_tonnage_logs, wards, demo_seed_state RESTART IDENTITY CASCADE`
  );
  await pool.end();
});

describe('fast demo reset', () => {
  let firstInjection;

  it('restores the clean dataset after a full demo run, in seconds, without regenerating', async () => {
    // The lot adds its own trip row to SYN-W27's log (D35), which the reset must remove too; the
    // injection leaves lot rows out, so it draws the same rows as after the reset (compared by value).
    const lot = await submitLot(pool, { wardCode: 'SYN-W27', weightKg: 250, contaminationPct: 12, scannedAt: DEMO_START });
    assert.ok(lot.lot.log_entry_id > 147206 + 883865);
    const inj = await injectTamper(pool, { wardCode: 'SYN-W27', kind: 'round', placement: 'spread' });
    firstInjection = (await pool.query(
      'SELECT entry_date::text, tonnage::text FROM ward_tonnage_logs WHERE is_injected_tamper ORDER BY id')).rows;
    assert.equal(inj.inserted, 144);
    await runAudit(pool, {});

    const r = await resetDemo(pool);
    assert.equal(r.mode, 'fast');
    assert.ok(r.seconds < 5, `fast reset took ${r.seconds} s`);
    assert.deepEqual([r.wards, r.logs, r.historyLogs, r.seed, r.removedRows], [40, 147206, 883865, 2026, 145]); // 144 injected + 1 lot row
    assert.match(r.dataNotice, /SYNTHETIC/);
    for (const t of ['lots', 'credits', 'credit_events', 'stub_payouts', 'stub_payout_shares', 'photo_scans', 'mrf_receipts', 'spot_checks',
      'audit_runs', 'audit_flags', 'ward_audit_scores']) {
      assert.equal(await count(t), 0, `${t} not empty`);
    }
    assert.equal(await count('ward_tonnage_logs'), 147206 + 883865);
  });

  it('gives the same audit, the same injected rows and flag #1 again, as after a full seed', async () => {
    await runAudit(pool, {});
    assert.deepEqual(await scores(), clean);
    await injectTamper(pool, { wardCode: 'SYN-W27', kind: 'round', placement: 'spread' });
    const again = (await pool.query(
      'SELECT entry_date::text, tonnage::text FROM ward_tonnage_logs WHERE is_injected_tamper ORDER BY id')).rows;
    assert.deepEqual(again, firstInjection);
    await runAudit(pool, {});
    const { rows } = await pool.query('SELECT min(id)::int AS first FROM audit_flags');
    assert.equal(rows[0].first, 1);
  });

  it('falls back to a full reseed when a seeded row was changed', async () => {
    await pool.query('UPDATE ward_tonnage_logs SET tonnage = tonnage + 1 WHERE id = 5');
    const r = await resetDemo(pool);
    assert.equal(r.mode, 'full');
    assert.match(r.fallbackReason, /differ/);
    const fast = await resetDemo(pool);
    assert.equal(fast.mode, 'fast', 'the full reseed records a fresh fingerprint');
    await runAudit(pool, {});
    assert.deepEqual(await scores(), clean);
  });

  it('falls back to a full reseed when the engine code changed since the seed', async () => {
    await pool.query(`UPDATE demo_seed_state SET engine_sha256 = 'stale'`);
    const r = await resetDemo(pool);
    assert.equal(r.mode, 'full');
    assert.match(r.fallbackReason, /engine code changed/);
  });

  it('falls back when the last seed was not the demo dataset', async () => {
    await pool.query(`UPDATE demo_seed_state SET request = '{"seed": 7, "params": {}}'`);
    const r = await resetDemo(pool);
    assert.equal(r.mode, 'full');
    assert.match(r.fallbackReason, /not the demo dataset/);
  });
});
