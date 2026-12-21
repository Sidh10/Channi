// Simulated MRF-receipt reconciliation per lot (decisions.md D33). Each test runs in a rolled-back
// transaction. The receipt weight is SYNTHETIC: typed in by the demo operator, not read from a weighbridge.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import {
  issueCredit, matureDueCredits, releaseAuditedCredits, runEscrowCycle, clearFlag, listCredits, ESCROW_HOLD_DAYS,
} from '../src/escrow.js';
import { recordMrfReceipt, MRF_TOLERANCE_PCT } from '../src/mrfReceipts.js';

after(() => pool.end());

const DAY = 24 * 60 * 60 * 1000;
const SCAN = new Date('2026-07-10T04:30:00Z');
const RECEIVED = new Date('2026-07-11T04:30:00Z');
const AFTER_HOLD = new Date(SCAN.getTime() + (ESCROW_HOLD_DAYS + 1) * DAY);
const PERIOD = { start: '2026-07-06', end: '2026-08-02' };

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
async function ward(c) {
  const { rows } = await c.query(
    `INSERT INTO wards (ward_code, name) VALUES ($1, 'test ward (synthetic)') RETURNING id`, [`TEST-MW${++seq}`]);
  return rows[0].id;
}

async function lotWithCredit(c, wardId, { weightKg = 100, scannedAt = SCAN } = {}) {
  const { rows } = await c.query(
    `INSERT INTO lots (lot_code, ward_id, weight_kg, band, band_source, contamination_pct, scanned_at)
     VALUES ($1, $2, $3, 'clean', 'mock_rule_based', 5, $4) RETURNING id`,
    [`TEST-ML${++seq}`, wardId, weightKg, scannedAt]
  );
  return { lotId: rows[0].id, credit: await issueCredit(c, rows[0].id) };
}

async function auditedRun(c, wardId) {
  const { rows } = await c.query(
    `INSERT INTO audit_runs (engine_version, period_start, period_end, finished_at)
     VALUES ('test', $1, $2, now()) RETURNING id`, [PERIOD.start, PERIOD.end]);
  await c.query(
    `INSERT INTO ward_audit_scores (audit_run_id, ward_id, confidence_score, flagged) VALUES ($1, $2, 0.9, false)`,
    [rows[0].id, wardId]);
  return rows[0].id;
}

const stateOf = async (c, creditId) => (await c.query(`SELECT state FROM credits WHERE id = $1`, [creditId])).rows[0].state;

test('the tolerance is a labelled placeholder of 5%', () => {
  assert.equal(MRF_TOLERANCE_PCT, 5);
});

test('a receipt within tolerance raises no flag, and the credit can then become tradable', () =>
  withTx(async (c) => {
    const w = await ward(c);
    const { lotId, credit } = await lotWithCredit(c, w, { weightKg: 100 });
    const r = await recordMrfReceipt(c, { lotId, receivedKg: 96, receivedAt: RECEIVED });
    assert.equal(r.receipt.within_tolerance, true);
    assert.equal(r.receipt.shortfall_pct, 4);
    assert.equal(r.receipt.source, 'simulated');
    assert.equal(r.flag, null);
    await auditedRun(c, w);
    assert.deepEqual(await runEscrowCycle(c, AFTER_HOLD), { matured: [credit.id], released: [credit.id] });
  }));

test('without an MRF receipt a matured credit is not released, even with an audit', () =>
  withTx(async (c) => {
    const w = await ward(c);
    const { lotId, credit } = await lotWithCredit(c, w);
    await auditedRun(c, w);
    assert.deepEqual(await matureDueCredits(c, AFTER_HOLD), [credit.id]);
    assert.deepEqual(await releaseAuditedCredits(c), []);
    await recordMrfReceipt(c, { lotId, receivedKg: 100, receivedAt: RECEIVED });
    assert.deepEqual(await releaseAuditedCredits(c), [credit.id]);
  }));

test('a short receipt opens a lot-level flag that holds only that lot', () =>
  withTx(async (c) => {
    const w = await ward(c);
    const short = await lotWithCredit(c, w, { weightKg: 250 });
    const sameWardSameDay = await lotWithCredit(c, w, { weightKg: 80 });
    const r = await recordMrfReceipt(c, { lotId: short.lotId, receivedKg: 200, receivedAt: RECEIVED });
    assert.equal(r.receipt.within_tolerance, false);
    assert.equal(r.receipt.shortfall_pct, 20);
    assert.equal(r.flag.check_type, 'mrf_receipt');
    assert.equal(r.flag.lot_id, short.lotId);
    assert.equal(r.flag.audit_run_id, null);
    assert.equal(r.flag.status, 'open');
    assert.equal(r.receipt.flag_id, r.flag.id);
    assert.equal(r.flag.details.declared_kg, 250);
    assert.equal(r.flag.details.received_kg, 200);

    await recordMrfReceipt(c, { lotId: sameWardSameDay.lotId, receivedKg: 80, receivedAt: RECEIVED });
    await auditedRun(c, w);
    const cycle = await runEscrowCycle(c, AFTER_HOLD);
    assert.deepEqual(cycle, { matured: [sameWardSameDay.credit.id], released: [sameWardSameDay.credit.id] });
    assert.equal(await stateOf(c, short.credit.id), 'pending');

    const rows = Object.fromEntries((await listCredits(c)).map((x) => [x.id, x]));
    assert.equal(rows[short.credit.id].held, true);
    assert.deepEqual(rows[short.credit.id].holding_flag_ids, [r.flag.id]);
    assert.equal(rows[short.credit.id].mrf_receipt.shortfall_pct, 20);
    assert.equal(rows[short.credit.id].mrf_receipt.within_tolerance, false);
    assert.equal(rows[sameWardSameDay.credit.id].held, false);
  }));

test('clearing a receipt flag lifts the hold', () =>
  withTx(async (c) => {
    const w = await ward(c);
    const { lotId, credit } = await lotWithCredit(c, w);
    const { flag } = await recordMrfReceipt(c, { lotId, receivedKg: 50, receivedAt: RECEIVED });
    await auditedRun(c, w);
    assert.deepEqual(await runEscrowCycle(c, AFTER_HOLD), { matured: [], released: [] });
    await clearFlag(c, flag.id);
    assert.deepEqual(await runEscrowCycle(c, AFTER_HOLD), { matured: [credit.id], released: [credit.id] });
  }));

test('receiving more than declared is within tolerance (the check is one-sided)', () =>
  withTx(async (c) => {
    const { lotId } = await lotWithCredit(c, await ward(c), { weightKg: 100 });
    const r = await recordMrfReceipt(c, { lotId, receivedKg: 130, receivedAt: RECEIVED });
    assert.equal(r.receipt.shortfall_pct, -30);
    assert.equal(r.receipt.within_tolerance, true);
    assert.equal(r.flag, null);
  }));

test('exactly at the tolerance passes; just past it is flagged', () =>
  withTx(async (c) => {
    const w = await ward(c);
    const a = await lotWithCredit(c, w, { weightKg: 100 });
    const b = await lotWithCredit(c, w, { weightKg: 100 });
    assert.equal((await recordMrfReceipt(c, { lotId: a.lotId, receivedKg: 95, receivedAt: RECEIVED })).flag, null);
    assert.notEqual((await recordMrfReceipt(c, { lotId: b.lotId, receivedKg: 94.99, receivedAt: RECEIVED })).flag, null);
  }));

test('bad receipts are refused', () =>
  withTx(async (c) => {
    const { lotId } = await lotWithCredit(c, await ward(c));
    await assert.rejects(recordMrfReceipt(c, { lotId: 999999, receivedKg: 10, receivedAt: RECEIVED }), (e) => e.status === 404);
    for (const receivedKg of [0, -5, 'abc', null, 1e9]) {
      await assert.rejects(recordMrfReceipt(c, { lotId, receivedKg, receivedAt: RECEIVED }), (e) => e.status === 400, String(receivedKg));
    }
    await assert.rejects(recordMrfReceipt(c, { lotId, receivedKg: 10, receivedAt: new Date(SCAN.getTime() - 1000) }),
      /before the lot was scanned/);
    await recordMrfReceipt(c, { lotId, receivedKg: 100, receivedAt: RECEIVED });
    await assert.rejects(recordMrfReceipt(c, { lotId, receivedKg: 100, receivedAt: RECEIVED }), (e) => e.status === 409);
  }));

test('no receipt once the credit is settled (tradable or clawed back)', () =>
  withTx(async (c) => {
    const w = await ward(c);
    const { lotId, credit } = await lotWithCredit(c, w);
    await c.query(`INSERT INTO audit_runs (engine_version, period_start, period_end, finished_at) VALUES ('t', $1, $2, now())`, [PERIOD.start, PERIOD.end]);
    await c.query(`UPDATE credits SET state = 'matured' WHERE id = $1`, [credit.id]);
    await c.query(`UPDATE credits SET state = 'tradable' WHERE id = $1`, [credit.id]);
    await assert.rejects(recordMrfReceipt(c, { lotId, receivedKg: 10, receivedAt: RECEIVED }), (e) => e.status === 409 && /already tradable/.test(e.message));
  }));

test('receipts are immutable and only simulated', () =>
  withTx(async (c) => {
    const { lotId } = await lotWithCredit(c, await ward(c));
    const { receipt } = await recordMrfReceipt(c, { lotId, receivedKg: 100, receivedAt: RECEIVED });
    await c.query('SAVEPOINT s');
    await assert.rejects(c.query(`UPDATE mrf_receipts SET received_kg = 1 WHERE id = $1`, [receipt.id]), /immutable/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    await assert.rejects(c.query(`DELETE FROM mrf_receipts WHERE id = $1`, [receipt.id]), /immutable/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    const other = await lotWithCredit(c, await ward(c));
    await assert.rejects(c.query(
      `INSERT INTO mrf_receipts (lot_id, received_kg, declared_kg, shortfall_pct, tolerance_pct, within_tolerance, source, received_at)
       VALUES ($1, 10, 100, 90, 5, true, 'weighbridge', now())`, [other.lotId]), /check/i);
    await c.query('ROLLBACK TO SAVEPOINT s');
  }));

test('lot-level flags carry a lot and no audit run; ward flags need a run and no lot', () =>
  withTx(async (c) => {
    const w = await ward(c);
    const { lotId } = await lotWithCredit(c, w);
    await c.query('SAVEPOINT s');
    await assert.rejects(c.query(
      `INSERT INTO audit_flags (ward_id, check_type, period_start, period_end) VALUES ($1, 'roundness', '2026-07-10', '2026-07-10')`,
      [w]), /audit_flags_scope/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    await assert.rejects(c.query(
      `INSERT INTO audit_flags (ward_id, lot_id, check_type, period_start, period_end) VALUES ($1, $2, 'roundness', '2026-07-10', '2026-07-10')`,
      [w, lotId]), /audit_flags_scope/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    const { flag } = await recordMrfReceipt(c, { lotId, receivedKg: 10, receivedAt: RECEIVED });
    await assert.rejects(c.query(`UPDATE audit_flags SET lot_id = NULL WHERE id = $1`, [flag.id]), /immutable apart from its status/);
    await c.query('ROLLBACK TO SAVEPOINT s');
  }));
