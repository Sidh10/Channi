// The Earn-as-you-Sort table can only ever hold simulated sandbox-stub payouts (decisions.md D4, D20).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { recordStubPayout, splitPayout, STUB_RATE_INR_PER_CREDIT, PREMIUM_SHARES } from '../src/payouts.js';

after(() => pool.end());

async function withLot(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const w = await c.query(`INSERT INTO wards (ward_code, name) VALUES ('TEST-PW', 'x') RETURNING id`);
    const l = await c.query(
      `INSERT INTO lots (lot_code, ward_id, weight_kg, band, band_source, contamination_pct)
       VALUES ('TEST-PL', $1, 10, 'mixed', 'mock_rule_based', 20) RETURNING id`,
      [w.rows[0].id]
    );
    return await fn(c, l.rows[0].id);
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
}

test('a stub payout is credits x the placeholder rate, simulated on the sandbox stub rail', () =>
  withLot(async (c, lotId) => {
    const p = await recordStubPayout(c, { lotId, credits: 5, weightKg: 10 });
    assert.equal(p.amount_inr, Number((5 * STUB_RATE_INR_PER_CREDIT).toFixed(2)));
    assert.equal(p.rail, 'upi_sandbox_stub');
    assert.equal(p.status, 'simulated');
    assert.equal(p.collector_ref, 'SYN-COLLECTOR-01');
  }));

test('the database refuses anything that looks like a real payment', async () => {
  for (const [col, value, constraint] of [
    ['rail', 'upi_live', /stub_payouts_rail_check/],
    ['status', 'paid', /stub_payouts_status_check/],
  ]) {
    await withLot(async (c, lotId) => {
      await assert.rejects(
        c.query(
          `INSERT INTO stub_payouts (lot_id, collector_ref, credits, rate_inr_per_credit, amount_inr, ${col})
           VALUES ($1, 'x', 1, 1, 1, $2)`,
          [lotId, value]
        ),
        constraint
      );
    });
  }
});

// Payout split (D26): flat part = worst-band value, premium above it split 40 / 40 / 20.
const sum = (s) => Math.round((s.flatInr + Object.values(s.shares).reduce((a, b) => a + b, 0)) * 100) / 100;

test('split: a heavily contaminated lot earns only the flat part, no premium', () => {
  const s = splitPayout({ amountInr: 25, credits: 25, weightKg: 250 });
  assert.deepEqual(s, { flatInr: 25, premiumInr: 0, shares: { picker_premium: 0, generator_premium: 0, platform_premium: 0 } });
});

test('split: a clean lot pays the floor flat and shares the rest 40 / 40 / 20', () => {
  const s = splitPayout({ amountInr: 250, credits: 250, weightKg: 250 });
  assert.equal(s.flatInr, 25);
  assert.equal(s.premiumInr, 225);
  assert.deepEqual(s.shares, { picker_premium: 90, generator_premium: 90, platform_premium: 45 });
  assert.deepEqual(PREMIUM_SHARES, { picker_premium: 40, generator_premium: 40, platform_premium: 20 });
});

test('split: parts always add up to the payout to the paisa', () => {
  for (const [weightKg, factor] of [[0.01, 1], [1.37, 0.5], [333.33, 1], [99.99, 0.5], [12345.67, 0.1], [7, 1]]) {
    const credits = Math.round(weightKg * factor * 10000) / 10000;
    const amountInr = Number((credits * STUB_RATE_INR_PER_CREDIT).toFixed(2));
    const s = splitPayout({ amountInr, credits, weightKg });
    assert.equal(sum(s), amountInr, `weight ${weightKg} factor ${factor}`);
    for (const v of [s.flatInr, ...Object.values(s.shares)]) assert.ok(v >= 0);
  }
});

test('recorded payout stores four simulated shares that sum to the payout', () =>
  withLot(async (c, lotId) => {
    const p = await recordStubPayout(c, { lotId, credits: 5, weightKg: 10 });
    assert.deepEqual(p.shares.map((s) => [s.role, s.amount_inr]), [
      ['flat', 1], ['picker_premium', 1.6], ['generator_premium', 1.6], ['platform_premium', 0.8],
    ]);
    assert.ok(p.shares.every((s) => s.status === 'simulated'));
    assert.equal(p.shares[0].recipient_ref, 'SYN-COLLECTOR-01');
    assert.equal(p.shares[2].recipient_ref, 'SYN-GENERATOR-01');
  }));

test('the database refuses shares that do not add up, edits, deletes and non-simulated status', async () => {
  await withLot(async (c, lotId) => {
    const p = await recordStubPayout(c, { lotId, credits: 5, weightKg: 10 });
    await c.query('SAVEPOINT s');
    await assert.rejects(c.query(`UPDATE stub_payout_shares SET amount_inr = 0 WHERE payout_id = $1`, [p.id]), /immutable/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    await assert.rejects(c.query(`DELETE FROM stub_payout_shares WHERE payout_id = $1`, [p.id]), /immutable/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    await assert.rejects(
      c.query(`INSERT INTO stub_payout_shares (payout_id, role, recipient_ref, amount_inr, status)
               VALUES ($1, 'flat', 'x', 1, 'paid')`, [p.id]),
      /stub_payout_shares_status_check|stub_payout_shares_payout_id_role_key/
    );
  });
  // The sum check is deferred to commit, so it needs a real transaction that commits.
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const w = await c.query(`INSERT INTO wards (ward_code, name) VALUES ('TEST-PS', 'x') RETURNING id`);
    const l = await c.query(
      `INSERT INTO lots (lot_code, ward_id, weight_kg, band, band_source, contamination_pct)
       VALUES ('TEST-PS', $1, 10, 'mixed', 'mock_rule_based', 20) RETURNING id`, [w.rows[0].id]);
    const p = await c.query(
      `INSERT INTO stub_payouts (lot_id, collector_ref, credits, rate_inr_per_credit, amount_inr)
       VALUES ($1, 'x', 5, 1, 5) RETURNING id`, [l.rows[0].id]);
    await c.query(`INSERT INTO stub_payout_shares (payout_id, role, recipient_ref, amount_inr)
                   VALUES ($1, 'flat', 'x', 4.99)`, [p.rows[0].id]);
    await assert.rejects(c.query('COMMIT'), /shares sum to 4.99 but the payout is 5/);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
  }
});
