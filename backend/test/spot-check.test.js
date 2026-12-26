// Random spot checks of the declared band (decisions.md D47, migration 017) and the duplicate-entry
// guard (D46). SYNTHETIC data only; the spot check's contamination estimate is typed in (simulated).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { submitLot, DUPLICATE_WINDOW_MIN } from '../src/lots.js';
import { listCredits, matureDueCredits, releaseAuditedCredits, confirmFlag, clearFlag, ESCROW_HOLD_DAYS } from '../src/escrow.js';
import { recordMrfReceipt } from '../src/mrfReceipts.js';
import {
  recordSpotCheck, spotCheckRate, isDrawn, drawFraction, chanceAtLeastOneChecked, SPOT_CHECK_DEFAULT_RATE,
} from '../src/spotChecks.js';
import { withTransaction } from '../src/db.js';

const DAY = 24 * 60 * 60 * 1000;
const SCAN = '2026-07-10T04:30:00Z';
const AFTER_HOLD = new Date(new Date(SCAN).getTime() + (ESCROW_HOLD_DAYS + 1) * DAY);
const PERIOD = { start: '2026-07-06', end: '2026-08-02' };
const WARD = 'TEST-SPOT';

after(async () => {
  delete process.env.SPOT_CHECK_RATE;
  await pool.query(
    `TRUNCATE stub_payout_shares, stub_payouts, credit_events, credits, mrf_receipts, spot_checks, lots, photo_scans,
              audit_flags, ward_audit_scores, audit_runs, ward_tonnage_logs, wards RESTART IDENTITY CASCADE`
  );
  await pool.end();
});

let wardId;
async function ensureWard() {
  if (wardId) return wardId;
  const { rows } = await pool.query(
    `INSERT INTO wards (ward_code, name) VALUES ($1, 'test ward (synthetic)') RETURNING id`, [WARD]);
  wardId = rows[0].id;
  const run = await pool.query(
    `INSERT INTO audit_runs (engine_version, period_start, period_end, finished_at) VALUES ('test', $1, $2, now()) RETURNING id`,
    [PERIOD.start, PERIOD.end]);
  await pool.query(
    `INSERT INTO ward_audit_scores (audit_run_id, ward_id, confidence_score, flagged) VALUES ($1, $2, 0.9, false)`,
    [run.rows[0].id, wardId]);
  return wardId;
}

let kg = 100;
// Each lot gets its own weight, so the duplicate guard never fires between unrelated tests.
async function lot({ rate, pct = 5 } = {}) {
  await ensureWard();
  process.env.SPOT_CHECK_RATE = String(rate);
  try {
    return await submitLot(pool, { wardCode: WARD, weightKg: ++kg, contaminationPct: pct, scannedAt: SCAN });
  } finally {
    process.env.SPOT_CHECK_RATE = '0';
  }
}

const tx = (fn) => withTransaction(fn, pool);
const creditOf = async (lotId) => (await listCredits(pool)).find((c) => c.lot_id === lotId);

test('the rate is a labelled placeholder of 1 in 5, overridable and validated', () => {
  assert.equal(SPOT_CHECK_DEFAULT_RATE, 0.2);
  assert.equal(spotCheckRate({}), 0.2);
  assert.equal(spotCheckRate({ SPOT_CHECK_RATE: '0' }), 0);
  assert.equal(spotCheckRate({ SPOT_CHECK_RATE: '1' }), 1);
  assert.throws(() => spotCheckRate({ SPOT_CHECK_RATE: '1.5' }), /between 0 and 1/);
  assert.throws(() => spotCheckRate({ SPOT_CHECK_RATE: 'often' }), /between 0 and 1/);
});

test('the draw is a recomputable hash of the lot code and close to the rate over many codes', () => {
  assert.equal(drawFraction('LOT-SYN-W01-ABCDEF12'), drawFraction('LOT-SYN-W01-ABCDEF12'));
  assert.equal(isDrawn('LOT-X', 0), false);
  assert.equal(isDrawn('LOT-X', 1), true);
  let drawn = 0;
  for (let i = 0; i < 5000; i++) if (isDrawn(`LOT-SYN-W01-${i.toString(16).padStart(8, '0').toUpperCase()}`, 0.2)) drawn++;
  assert.ok(drawn > 900 && drawn < 1100, `${drawn} of 5000 drawn at 0.2`);
  // 1 - 0.8^10: the chance a collector over-declaring 10 lots has at least one checked, at the placeholder rate.
  assert.ok(Math.abs(chanceAtLeastOneChecked(0.2, 10) - 0.8926) < 0.0001);
});

test('a drawn lot needs its spot check before it can become tradable; an agreeing check releases it', async () => {
  const r = await lot({ rate: 1 });
  assert.equal(r.lot.spot_check_selected, true);
  assert.equal(Number(r.lot.spot_check_rate), 1);
  await tx((c) => recordMrfReceipt(c, { lotId: r.lot.id, receivedKg: r.lot.weight_kg, receivedAt: SCAN }));
  await tx((c) => matureDueCredits(c, AFTER_HOLD));
  await tx((c) => releaseAuditedCredits(c));
  assert.equal((await creditOf(r.lot.id)).state, 'matured', 'no spot check yet, so not tradable');

  const { spotCheck, flag } = await tx((c) => recordSpotCheck(c, { lotId: r.lot.id, contaminationPct: 8, checkedAt: SCAN }));
  assert.equal(flag, null);
  assert.deepEqual([spotCheck.declared_band, spotCheck.found_band, spotCheck.worse, spotCheck.source], ['clean', 'clean', false, 'simulated']);
  await tx((c) => releaseAuditedCredits(c));
  const c = await creditOf(r.lot.id);
  assert.equal(c.state, 'tradable');
  assert.equal(c.spot_check.found_band, 'clean');
});

test('a lot not drawn trades without a spot check', async () => {
  const r = await lot({ rate: 0 });
  assert.equal(r.lot.spot_check_selected, false);
  await tx((c) => recordMrfReceipt(c, { lotId: r.lot.id, receivedKg: r.lot.weight_kg, receivedAt: SCAN }));
  await tx((c) => matureDueCredits(c, AFTER_HOLD));
  await tx((c) => releaseAuditedCredits(c));
  assert.equal((await creditOf(r.lot.id)).state, 'tradable');
});

test('a check that finds a worse band opens a lot-level flag holding only that lot; confirm claws it back', async () => {
  const bad = await lot({ rate: 1, pct: 4 });
  const other = await lot({ rate: 0, pct: 4 });
  const { spotCheck, flag } = await tx((c) => recordSpotCheck(c, { lotId: bad.lot.id, contaminationPct: 40, checkedAt: SCAN }));
  assert.equal(spotCheck.worse, true);
  assert.equal(spotCheck.found_band, 'heavily_contaminated');
  assert.deepEqual([flag.check_type, flag.lot_id, flag.audit_run_id, flag.status], ['spot_check', bad.lot.id, null, 'open']);
  assert.equal(spotCheck.flag_id, flag.id);
  const credits = await listCredits(pool);
  const held = credits.find((c) => c.lot_id === bad.lot.id);
  assert.equal(held.held, true);
  assert.deepEqual(held.holding_flags.map((f) => [f.check_type, f.lot_level]), [['spot_check', true]]);
  assert.equal(credits.find((c) => c.lot_id === other.lot.id).held, false, 'same ward and day, untouched');
  const res = await tx((c) => confirmFlag(c, flag.id, { creditIds: [held.id] }));
  assert.deepEqual(res.clawedBack, [held.id]);
});

test('a worse finding cleared on inspection releases the lot', async () => {
  const r = await lot({ rate: 1, pct: 4 });
  const { flag } = await tx((c) => recordSpotCheck(c, { lotId: r.lot.id, contaminationPct: 15, checkedAt: SCAN }));
  assert.equal(flag.details.found_band, 'mixed');
  await tx((c) => clearFlag(c, flag.id));
  assert.equal((await creditOf(r.lot.id)).held, false);
});

test('one spot check per lot, immutable, not before the scan, not on a settled credit, and the draw is fixed', async () => {
  const r = await lot({ rate: 1 });
  await assert.rejects(tx((c) => recordSpotCheck(c, { lotId: r.lot.id, contaminationPct: 5, checkedAt: '2026-07-01T00:00:00Z' })), /before the lot was scanned/);
  await assert.rejects(tx((c) => recordSpotCheck(c, { lotId: r.lot.id, contaminationPct: 140 })), /between 0 and 100/);
  const { spotCheck } = await tx((c) => recordSpotCheck(c, { lotId: r.lot.id, contaminationPct: 5, checkedAt: SCAN }));
  await assert.rejects(tx((c) => recordSpotCheck(c, { lotId: r.lot.id, contaminationPct: 5, checkedAt: SCAN })), /already has a spot check/);
  await assert.rejects(pool.query(`UPDATE spot_checks SET found_band = 'mixed' WHERE id = $1`, [spotCheck.id]), /immutable/);
  await assert.rejects(pool.query(`DELETE FROM spot_checks WHERE id = $1`, [spotCheck.id]), /immutable/);
  await assert.rejects(pool.query(`UPDATE lots SET spot_check_selected = false WHERE id = $1`, [r.lot.id]), /fixed at creation/);
  await assert.rejects(tx((c) => recordSpotCheck(c, { lotId: 999999, contaminationPct: 5 })), /not found/);

  const done = await lot({ rate: 0 });
  await tx((c) => recordMrfReceipt(c, { lotId: done.lot.id, receivedKg: done.lot.weight_kg, receivedAt: SCAN }));
  await tx((c) => matureDueCredits(c, AFTER_HOLD));
  await tx((c) => releaseAuditedCredits(c));
  await assert.rejects(tx((c) => recordSpotCheck(c, { lotId: done.lot.id, contaminationPct: 5, checkedAt: SCAN })), /already tradable/);
});

test('a lot whose band came from a photo scan at entry is not drawn', async () => {
  await ensureWard();
  const s = await pool.query(
    `INSERT INTO photo_scans (source, declared_stream, contamination_pct, items, sample_id)
     VALUES ('demo_sample', 'plastic', 5, '[]', 'test-sample') RETURNING id`);
  process.env.SPOT_CHECK_RATE = '1';
  try {
    const r = await submitLot(pool, { wardCode: WARD, weightKg: ++kg, photoScanId: s.rows[0].id, scannedAt: SCAN });
    assert.equal(r.lot.spot_check_selected, false);
    assert.equal(r.lot.spot_check_rate, null);
  } finally {
    process.env.SPOT_CHECK_RATE = '0';
  }
});

test('D46: the same lot entered twice within the window is refused unless confirmed as a different lot', async () => {
  await ensureWard();
  const args = { wardCode: WARD, weightKg: 777, contaminationPct: 12, scannedAt: SCAN, pickerId: 'SYN-WP-0009' };
  const first = await submitLot(pool, args);
  await assert.rejects(submitLot(pool, { ...args, scannedAt: '2026-07-10T04:35:00Z' }), (err) => {
    assert.equal(err.status, 409);
    assert.match(err.message, /looks like lot .* entered again/);
    assert.equal(err.body.duplicateOf, first.lot.lot_code);
    return true;
  });
  // Different weight, different picker, or outside the window: a different lot.
  await submitLot(pool, { ...args, weightKg: 778 });
  await submitLot(pool, { ...args, pickerId: 'SYN-WP-0010' });
  await submitLot(pool, { ...args, scannedAt: new Date(new Date(SCAN).getTime() + (DUPLICATE_WINDOW_MIN + 1) * 60000).toISOString() });
  const again = await submitLot(pool, { ...args, confirmDuplicate: true });
  assert.notEqual(again.lot.lot_code, first.lot.lot_code);
});
