// Buyer view (decisions.md D49, migration 018): only tradable credits are offered, a synthetic buyer
// can reserve and then buy one (simulated: no price, no money, the credit stays tradable), and an
// audit evidence summary lists what the demo checked for that lot. It is never a certificate.
// Every weight, receipt, audit result and buyer here is SYNTHETIC or SIMULATED.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { createApp } from '../src/app.js';
import { ACTIVITY_TABLES } from '../src/syntheticData.js';
import { issueCredit, runEscrowCycle, ESCROW_HOLD_DAYS } from '../src/escrow.js';
import { recordMrfReceipt } from '../src/mrfReceipts.js';
import {
  BUYER_KINDS, MARKET_LABELS, auditEvidence, cancelReservation, listMarket, marketEnabled, purchaseReservation, reserveLot,
} from '../src/market.js';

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
    `INSERT INTO wards (ward_code, name) VALUES ($1, 'test ward (synthetic)') RETURNING id, ward_code`, [`TEST-BW${++seq}`]);
  return rows[0];
}

async function lot(c, wardId, { weightKg = 100, band = 'clean', contaminationPct = 5 } = {}) {
  const { rows } = await c.query(
    `INSERT INTO lots (lot_code, ward_id, weight_kg, band, band_source, contamination_pct, scanned_at)
     VALUES ($1, $2, $3, $4, 'mock_rule_based', $5, $6) RETURNING id, lot_code`,
    [`TEST-BL${++seq}`, wardId, weightKg, band, contaminationPct, SCAN]);
  return { ...rows[0], credit: await issueCredit(c, rows[0].id) };
}

async function auditedRun(c, wardId, { flagged = false } = {}) {
  const { rows } = await c.query(
    `INSERT INTO audit_runs (engine_version, period_start, period_end, finished_at)
     VALUES ('test', $1, $2, now()) RETURNING id`, [PERIOD.start, PERIOD.end]);
  await c.query(
    `INSERT INTO ward_audit_scores (audit_run_id, ward_id, confidence_score, flagged) VALUES ($1, $2, 0.9, $3)`,
    [rows[0].id, wardId, flagged]);
  return rows[0].id;
}

// One ward with a tradable lot (receipt 98 of 100 kg, audited) and a pending lot (no receipt).
async function market(c) {
  const w = await ward(c);
  const sold = await lot(c, w.id, { weightKg: 100 });
  await recordMrfReceipt(c, { lotId: sold.id, receivedKg: 98, receivedAt: RECEIVED });
  const waiting = await lot(c, w.id, { weightKg: 40 });
  const runId = await auditedRun(c, w.id);
  const cycle = await runEscrowCycle(c, AFTER_HOLD);
  assert.deepEqual(cycle.released, [sold.credit.id]);
  return { w, sold, waiting, runId };
}

const BUYER = { buyerKind: 'bulk_generator', buyerRef: 'SYN-BUYER-0001' };

describe('labels and switch', () => {
  test('three buyer kinds, bulk generators first, and the labels say what this is not', () => {
    assert.deepEqual(Object.keys(BUYER_KINDS), ['bulk_generator', 'recycler', 'producer']);
    assert.match(MARKET_LABELS.notCertificate, /not a certificate/i);
    assert.match(MARKET_LABELS.notCertificate, /only the local body/i);
    assert.match(MARKET_LABELS.notCertificate, /registered plastic waste processors/i);
    assert.match(MARKET_LABELS.noPrice, /no price/i);
    assert.match(MARKET_LABELS.noPrice, /no money moves/i);
    assert.match(MARKET_LABELS.buyerId, /synthetic/i);
    assert.match(MARKET_LABELS.simulated, /simulated/i);
    assert.doesNotMatch(Object.values(MARKET_LABELS).join(' '), /₹|INR|rupee/i);
  });

  test('on unless MARKET_VIEW=off', () => {
    assert.equal(marketEnabled({}), true);
    assert.equal(marketEnabled({ MARKET_VIEW: 'on' }), true);
    assert.equal(marketEnabled({ MARKET_VIEW: ' OFF ' }), false);
  });

  test('the reset truncates reservations', () => {
    assert.match(ACTIVITY_TABLES, /\bmarket_reservations\b/);
  });
});

describe('what a buyer sees', () => {
  test('only tradable credits are offered, with receipt and audit; the rest are only counted', () =>
    withTx(async (c) => {
      const { w, sold, runId } = await market(c);
      const m = await listMarket(c);
      const mine = m.lots.filter((l) => l.ward_code === w.ward_code);
      assert.equal(mine.length, 1);
      const l = mine[0];
      assert.equal(l.credit_id, sold.credit.id);
      assert.equal(l.lot_code, sold.lot_code);
      assert.equal(l.band, 'clean');
      assert.equal(l.weight_kg, 100);
      assert.equal(l.received_kg, 98);
      assert.equal(l.receipt_source, 'simulated');
      assert.equal(l.audit_run_id, runId);
      assert.equal(l.confidence_score, 0.9);
      assert.equal(l.reservation, null);
      assert.ok(m.notOffered.matured >= 1); // the lot with no receipt matured but is not offered
    }));
});

describe('reserve and buy (simulated)', () => {
  test('reserve, then buy: the credit stays tradable and no payout is written', () =>
    withTx(async (c) => {
      const { sold } = await market(c);
      const payoutsBefore = (await c.query('SELECT count(*)::int AS n FROM stub_payouts')).rows[0].n;
      const r = await reserveLot(c, { creditId: sold.credit.id, ...BUYER });
      assert.equal(r.status, 'reserved');
      assert.equal(r.buyer_ref, 'SYN-BUYER-0001');
      assert.equal(r.source, 'simulated');
      const listed = (await listMarket(c)).lots.find((l) => l.credit_id === sold.credit.id);
      assert.equal(listed.reservation.status, 'reserved');
      const p = await purchaseReservation(c, r.id);
      assert.equal(p.status, 'purchased');
      const credit = (await c.query('SELECT state FROM credits WHERE id = $1', [sold.credit.id])).rows[0];
      assert.equal(credit.state, 'tradable');
      assert.equal((await c.query('SELECT count(*)::int AS n FROM stub_payouts')).rows[0].n, payoutsBefore);
      await assert.rejects(cancelReservation(c, r.id), { status: 409 });
    }));

  test('one live reservation per lot; a cancelled lot can be reserved again', () =>
    withTx(async (c) => {
      const { sold } = await market(c);
      const r = await reserveLot(c, { creditId: sold.credit.id, ...BUYER });
      await assert.rejects(reserveLot(c, { creditId: sold.credit.id, buyerKind: 'recycler', buyerRef: 'SYN-BUYER-0002' }),
        { status: 409 });
      assert.equal((await cancelReservation(c, r.id)).status, 'cancelled');
      await assert.rejects(purchaseReservation(c, r.id), { status: 409 });
      const again = await reserveLot(c, { creditId: sold.credit.id, buyerKind: 'recycler', buyerRef: 'syn-buyer-0002' });
      assert.equal(again.buyer_ref, 'SYN-BUYER-0002');
      assert.equal(again.buyer_kind, 'recycler');
    }));

  test('a credit that is not tradable cannot be reserved (API and trigger)', () =>
    withTx(async (c) => {
      const { waiting } = await market(c);
      await assert.rejects(reserveLot(c, { creditId: waiting.credit.id, ...BUYER }), { status: 409 });
      await assert.rejects(
        c.query(`INSERT INTO market_reservations (credit_id, buyer_kind, buyer_ref) VALUES ($1, 'recycler', 'SYN-BUYER-0003')`,
          [waiting.credit.id]),
        /not tradable/);
    }));

  test('buyer IDs are synthetic only and kinds are the three listed', () =>
    withTx(async (c) => {
      const { sold } = await market(c);
      for (const buyerRef of ['Tata Steel', 'SYN-BUYER-1', 'SYN-BUYER-1234567', 'SYN-WP-0001', '', undefined]) {
        await assert.rejects(reserveLot(c, { creditId: sold.credit.id, buyerKind: 'recycler', buyerRef }), { status: 400 });
      }
      await assert.rejects(reserveLot(c, { creditId: sold.credit.id, buyerKind: 'trader', buyerRef: 'SYN-BUYER-0001' }),
        { status: 400 });
      await assert.rejects(reserveLot(c, { creditId: 999999, ...BUYER }), { status: 404 });
      await assert.rejects(purchaseReservation(c, 999999), { status: 404 });
    }));

  test('a reservation is immutable apart from a legal status move, and never deleted', () =>
    withTx(async (c) => {
      const { sold } = await market(c);
      const r = await reserveLot(c, { creditId: sold.credit.id, ...BUYER });
      await c.query('SAVEPOINT s');
      await assert.rejects(c.query(`UPDATE market_reservations SET buyer_ref = 'SYN-BUYER-0009' WHERE id = $1`, [r.id]), /immutable/);
      await c.query('ROLLBACK TO SAVEPOINT s');
      await assert.rejects(c.query(`DELETE FROM market_reservations WHERE id = $1`, [r.id]), /cannot be deleted/);
      await c.query('ROLLBACK TO SAVEPOINT s');
      await purchaseReservation(c, r.id);
      await assert.rejects(c.query(`UPDATE market_reservations SET status = 'reserved' WHERE id = $1`, [r.id]), /illegal/);
    }));
});

describe('audit evidence summary', () => {
  test('lists the lot, receipt, audit, flags and history, with the not-a-certificate label', () =>
    withTx(async (c) => {
      const { w, sold, runId } = await market(c);
      const e = await auditEvidence(c, sold.lot_code.toLowerCase());
      assert.equal(e.lot.lot_code, sold.lot_code);
      assert.equal(e.lot.ward_code, w.ward_code);
      assert.equal(e.credit.state, 'tradable');
      assert.equal(e.mrfReceipt.received_kg, 98);
      assert.equal(e.mrfReceipt.within_tolerance, true);
      assert.equal(e.spotCheck.selected, false); // inserted directly, so never drawn (D47)
      assert.equal(e.audit.run_id, runId);
      assert.deepEqual([e.audit.period_start, e.audit.period_end], [PERIOD.start, PERIOD.end]);
      assert.equal(e.audit.ward_flagged, false);
      assert.deepEqual(e.flags, []);
      assert.deepEqual(e.events.map((x) => x.to_state), ['pending', 'matured', 'tradable']);
      assert.equal(e.reservation, null);
      assert.match(e.labels.notCertificate, /not a certificate/i);
    }));

  test('only for tradable lots; unknown codes are 404', () =>
    withTx(async (c) => {
      const { waiting } = await market(c);
      await assert.rejects(auditEvidence(c, waiting.lot_code), { status: 409 });
      await assert.rejects(auditEvidence(c, 'NO-SUCH-LOT'), { status: 404 });
    }));
});

describe('API', () => {
  test('routes, meta and the off switch', async () => {
    const w = await ward(pool);
    const sold = await lot(pool, w.id);
    await recordMrfReceipt(pool, { lotId: sold.id, receivedKg: 99, receivedAt: RECEIVED });
    await auditedRun(pool, w.id);
    await runEscrowCycle(pool, AFTER_HOLD);
    const server = createApp().listen(0);
    const off = createApp({ marketView: false }).listen(0);
    const url = (s, p) => `http://localhost:${s.address().port}${p}`;
    const post = (s, p, body) => fetch(url(s, p), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    try {
      const meta = await (await fetch(url(server, '/api/meta'))).json();
      assert.equal(meta.market.enabled, true);
      assert.deepEqual(Object.keys(meta.market.buyerKinds), ['bulk_generator', 'recycler', 'producer']);
      const m = await (await fetch(url(server, '/api/market'))).json();
      assert.match(m.dataNotice, /SYNTHETIC/);
      assert.ok(m.lots.some((l) => l.credit_id === sold.credit.id));
      const res = await post(server, '/api/market/reservations', { creditId: sold.credit.id, ...BUYER });
      assert.equal(res.status, 201);
      const r = await res.json();
      assert.equal((await post(server, `/api/market/reservations/${r.id}/purchase`)).status, 200);
      const ev = await fetch(url(server, `/api/market/evidence/${sold.lot_code}`));
      assert.equal(ev.status, 200);
      assert.equal((await ev.json()).reservation.status, 'purchased');
      assert.equal((await post(server, '/api/market/reservations', { creditId: sold.credit.id, buyerKind: 'recycler', buyerRef: 'Acme' })).status, 400);

      assert.equal((await (await fetch(url(off, '/api/meta'))).json()).market.enabled, false);
      assert.equal((await fetch(url(off, '/api/market'))).status, 404);
    } finally {
      server.close();
      off.close();
      await pool.query(`TRUNCATE ${ACTIVITY_TABLES}, ward_tonnage_logs, wards RESTART IDENTITY CASCADE`);
    }
  });
});
