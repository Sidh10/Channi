// Cleanup credits for low-value waste (decisions.md D40, migration 014; rules from D27).
// A second ledger, in its own unit (kg received at an end-of-life facility), that never mixes with
// material credits. A cleanup credit counts only the facility receipt's weight, and only once that
// receipt exists. Every weight here is SYNTHETIC and every receipt is SIMULATED (typed in).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { createApp } from '../src/app.js';
import { ACTIVITY_TABLES } from '../src/syntheticData.js';
import {
  CLEANUP_SITE_FACTOR, CLEANUP_TOLERANCE_PCT, CLEANUP_UNIT, CLEANUP_WASTE_KINDS, CLEANUP_FACILITY_KINDS, CLEANUP_LABELS,
  cleanupEnabled, listCleanup, recordCleanupLot, recordCleanupReceipt, resolveCleanupHold,
} from '../src/cleanupCredits.js';

after(() => pool.end());

const COLLECTED = new Date('2026-07-20T04:30:00Z');
const RECEIVED = new Date('2026-07-21T04:30:00Z');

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
  const code = `TEST-CW${++seq}`;
  await c.query(`INSERT INTO wards (ward_code, name) VALUES ($1, 'test ward (synthetic)')`, [code]);
  return code;
}

async function lot(c, { collectedKg = 40, wasteKind = 'multilayer_packaging' } = {}) {
  const wardCode = await ward(c);
  return recordCleanupLot(c, { wardCode, wasteKind, collectedKg, collectedAt: COLLECTED });
}

const receipt = (c, id, receivedKg, extra = {}) =>
  recordCleanupReceipt(c, { cleanupLotId: id, receivedKg, facilityKind: 'co_processing', receivedAt: RECEIVED, ...extra });

describe('placeholders and labels', () => {
  test('site factor is the placeholder 1.0 and the tolerance reuses the 5% placeholder', () => {
    assert.equal(CLEANUP_SITE_FACTOR, 1.0);
    assert.equal(CLEANUP_TOLERANCE_PCT, 5);
  });

  test('the unit is its own, and the labels say what this is not', () => {
    assert.match(CLEANUP_UNIT, /received/);
    assert.match(CLEANUP_LABELS.notEpr, /not an EPR certificate/i);
    assert.match(CLEANUP_LABELS.separateLedger, /never added/i);
    assert.match(CLEANUP_LABELS.receipt, /simulated/i);
    assert.match(CLEANUP_LABELS.endOfLife, /end-of-life/i);
    assert.doesNotMatch(Object.values(CLEANUP_LABELS).join(' '), /circular/i);
    assert.ok(CLEANUP_WASTE_KINDS.multilayer_packaging);
    assert.ok(CLEANUP_FACILITY_KINDS.co_processing);
  });

  test('on unless CLEANUP_CREDITS=off', () => {
    assert.equal(cleanupEnabled({}), true);
    assert.equal(cleanupEnabled({ CLEANUP_CREDITS: 'on' }), true);
    assert.equal(cleanupEnabled({ CLEANUP_CREDITS: 'off' }), false);
    assert.equal(cleanupEnabled({ CLEANUP_CREDITS: 'OFF' }), false);
  });
});

describe('collection, receipt and reconciliation', () => {
  test('a collected lot earns nothing until a facility receipt exists', () => withTx(async (c) => {
    const r = await lot(c);
    assert.equal(r.credit.state, 'awaiting_receipt');
    assert.equal(r.credit.credit_kg, null);
    assert.match(r.lot.lot_code, /^CL-TEST-CW\d+-[0-9A-F]{8}$/);
    assert.equal(Number(r.lot.collected_kg), 40);
    assert.equal(r.lot.data_origin, 'synthetic');
  }));

  test('a receipt within tolerance verifies the credit at the RECEIVED weight, not the collected one', () => withTx(async (c) => {
    const { lot: l } = await lot(c, { collectedKg: 40 });
    const r = await receipt(c, l.id, 38.5); // 3.75% short
    assert.equal(r.receipt.within_tolerance, true);
    assert.equal(Number(r.receipt.shortfall_pct), 3.75);
    assert.equal(r.credit.state, 'verified');
    assert.equal(Number(r.credit.credit_kg), 38.5);
  }));

  test('more received than collected verifies, but the credit is capped at the collected weight', () => withTx(async (c) => {
    const { lot: l } = await lot(c, { collectedKg: 40 });
    const r = await receipt(c, l.id, 41);
    assert.equal(Number(r.receipt.received_kg), 41); // the receipt keeps what was typed in
    assert.equal(r.credit.state, 'verified');
    assert.equal(Number(r.credit.credit_kg), 40);
  }));

  test('a receipt far above the collected weight cannot inflate the credit (10 kg collected, 900 kg receipt)', () => withTx(async (c) => {
    const { lot: l } = await lot(c, { collectedKg: 10 });
    const r = await receipt(c, l.id, 900);
    assert.equal(Number(r.receipt.received_kg), 900);
    assert.equal(r.credit.state, 'verified');
    assert.equal(Number(r.credit.credit_kg), 10);
    const row = (await listCleanup(c)).lots.find((x) => x.id === l.id);
    assert.equal(Number(row.credit_kg), 10);
  }));

  test('exactly 5% short is within tolerance; more is held for inspection with no credit kg', () => withTx(async (c) => {
    const a = await lot(c, { collectedKg: 100 });
    assert.equal((await receipt(c, a.lot.id, 95)).credit.state, 'verified');
    const b = await lot(c, { collectedKg: 100 });
    const r = await receipt(c, b.lot.id, 80);
    assert.equal(r.receipt.within_tolerance, false);
    assert.equal(r.credit.state, 'held');
    assert.equal(r.credit.credit_kg, null);
  }));

  test('a held credit is verified at the received weight, or rejected with none', () => withTx(async (c) => {
    const a = await lot(c, { collectedKg: 100 });
    await receipt(c, a.lot.id, 80);
    const v = await resolveCleanupHold(c, { cleanupLotId: a.lot.id, outcome: 'verify' });
    assert.equal(v.state, 'verified');
    assert.equal(Number(v.credit_kg), 80);

    const b = await lot(c, { collectedKg: 100 });
    await receipt(c, b.lot.id, 50);
    const x = await resolveCleanupHold(c, { cleanupLotId: b.lot.id, outcome: 'reject' });
    assert.equal(x.state, 'rejected');
    assert.equal(x.credit_kg, null);
  }));

  test('only a held credit can be resolved', () => withTx(async (c) => {
    const { lot: l } = await lot(c);
    await assert.rejects(resolveCleanupHold(c, { cleanupLotId: l.id, outcome: 'verify' }), { status: 409 });
    await assert.rejects(resolveCleanupHold(c, { cleanupLotId: l.id, outcome: 'maybe' }), { status: 400 });
  }));

  test('one receipt per lot, and receipts are immutable', () => withTx(async (c) => {
    const { lot: l } = await lot(c);
    await receipt(c, l.id, 40);
    await assert.rejects(receipt(c, l.id, 40), { status: 409 });
    await assert.rejects(c.query('UPDATE cleanup_receipts SET received_kg = 1'), /immutable/);
  }));

  test('bad input is refused', () => withTx(async (c) => {
    const wardCode = await ward(c);
    const base = { wardCode, wasteKind: 'multilayer_packaging', collectedKg: 10, collectedAt: COLLECTED };
    await assert.rejects(recordCleanupLot(c, { ...base, wardCode: 'NOPE' }), { status: 400 });
    await assert.rejects(recordCleanupLot(c, { ...base, wasteKind: 'pet_bottles' }), { status: 400 });
    await assert.rejects(recordCleanupLot(c, { ...base, collectedKg: 0 }), { status: 400 });
    const { lot: l } = await recordCleanupLot(c, base);
    await assert.rejects(receipt(c, l.id, 10, { facilityKind: 'landfill' }), { status: 400 });
    await assert.rejects(receipt(c, l.id, -1), { status: 400 });
    await assert.rejects(receipt(c, l.id, 10, { receivedAt: new Date('2026-07-19T00:00:00Z') }), { status: 400 });
    await assert.rejects(receipt(c, 999999, 10), { status: 404 });
  }));
});

describe('the database enforces the rules too (not a security boundary, like D9)', () => {
  test('no credit kg without a receipt, and terminal states stay terminal', () => withTx(async (c) => {
    const { lot: l, credit } = await lot(c);
    await c.query('SAVEPOINT s');
    await assert.rejects(
      c.query(`UPDATE cleanup_credits SET state = 'verified', credit_kg = 40 WHERE id = $1`, [credit.id]), /receipt/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    await receipt(c, l.id, 40);
    await assert.rejects(c.query(`UPDATE cleanup_credits SET state = 'rejected', credit_kg = NULL WHERE id = $1`, [credit.id]), /illegal/);
  }));

  test('a verified credit must equal the receipt weight times the site factor', () => withTx(async (c) => {
    const { lot: l, credit } = await lot(c, { collectedKg: 100 });
    await receipt(c, l.id, 80); // held
    await assert.rejects(
      c.query(`UPDATE cleanup_credits SET state = 'verified', credit_kg = 100 WHERE id = $1`, [credit.id]), /receipt/);
  }));

  test('a verified credit can never exceed the collected weight times the site factor', () => withTx(async (c) => {
    const { lot: l, credit } = await lot(c, { collectedKg: 10 });
    await receipt(c, l.id, 900); // verified, capped at 10
    await c.query(`ALTER TABLE cleanup_credits DISABLE TRIGGER cleanup_credits_validate_change`);
    await c.query(`UPDATE cleanup_credits SET state = 'awaiting_receipt', credit_kg = NULL WHERE id = $1`, [credit.id]);
    await c.query(`ALTER TABLE cleanup_credits ENABLE TRIGGER cleanup_credits_validate_change`);
    await c.query('SAVEPOINT s');
    await assert.rejects(
      c.query(`UPDATE cleanup_credits SET state = 'verified', credit_kg = 900 WHERE id = $1`, [credit.id]), /collected|receipt/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    const ok = await c.query(`UPDATE cleanup_credits SET state = 'verified', credit_kg = 10 WHERE id = $1 RETURNING credit_kg`, [credit.id]);
    assert.equal(Number(ok.rows[0].credit_kg), 10);
  }));
});

describe('kept apart from the material ledger and the audit log', () => {
  test('cleanup lots never write ward log rows, material lots, credits or payouts', () => withTx(async (c) => {
    const count = async (t) => (await c.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
    const before = { logs: await count('ward_tonnage_logs'), lots: await count('lots'), credits: await count('credits'), payouts: await count('stub_payouts') };
    const { lot: l } = await lot(c);
    await receipt(c, l.id, 40);
    assert.deepEqual(
      { logs: await count('ward_tonnage_logs'), lots: await count('lots'), credits: await count('credits'), payouts: await count('stub_payouts') },
      before);
  }));

  test('the listing totals verified cleanup kg on their own', () => withTx(async (c) => {
    const a = await lot(c, { collectedKg: 40 });
    await receipt(c, a.lot.id, 39);
    const b = await lot(c, { collectedKg: 100 });
    await receipt(c, b.lot.id, 50); // held
    await lot(c, { collectedKg: 7 }); // awaiting
    const r = await listCleanup(c);
    const mine = r.lots.filter((x) => x.lot_code.startsWith('CL-TEST-CW'));
    assert.equal(mine.length, 3);
    assert.equal(r.totals.unit, CLEANUP_UNIT);
    assert.equal(r.totals.verifiedKg, 39);
    assert.equal(r.totals.byState.held, 1);
    assert.equal(r.totals.byState.awaiting_receipt, 1);
  }));

  test('Reset demo truncates the cleanup tables', () => {
    for (const t of ['cleanup_receipts', 'cleanup_credits', 'cleanup_lots']) assert.match(ACTIVITY_TABLES, new RegExp(`\\b${t}\\b`));
  });
});

describe('API', () => {
  const TOKEN = 'test-operator-token-0123';
  let on, off, guarded, wardCode;
  const listen = (app) => new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const call = async (server, method, path, body, headers = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method, headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };

  before(async () => {
    on = await listen(createApp({ demoToken: '', cleanupCredits: true }));
    off = await listen(createApp({ demoToken: '', cleanupCredits: false }));
    guarded = await listen(createApp({ demoToken: TOKEN, cleanupCredits: true }));
    wardCode = `TEST-CWAPI${Date.now() % 100000}`;
    await pool.query(`INSERT INTO wards (ward_code, name) VALUES ($1, 'test ward (synthetic)')`, [wardCode]);
  });
  after(async () => {
    on.close(); off.close(); guarded.close();
    await pool.query(`TRUNCATE cleanup_receipts, cleanup_credits, cleanup_lots RESTART IDENTITY CASCADE`);
    await pool.query(`DELETE FROM wards WHERE ward_code = $1`, [wardCode]);
  });

  test('collect, receipt, held, resolve, list', async () => {
    const lotRes = await call(on, 'POST', '/api/cleanup/lots',
      { wardCode, wasteKind: 'mixed_litter', collectedKg: 25, collectedAt: COLLECTED.toISOString() });
    assert.equal(lotRes.status, 201);
    const id = lotRes.body.lot.id;
    const r = await call(on, 'POST', `/api/cleanup/lots/${id}/receipt`,
      { receivedKg: 20, facilityKind: 'waste_to_energy', receivedAt: RECEIVED.toISOString() });
    assert.equal(r.status, 201);
    assert.equal(r.body.credit.state, 'held');
    const v = await call(on, 'POST', `/api/cleanup/lots/${id}/resolve`, { outcome: 'verify' });
    assert.equal(v.status, 200);
    assert.equal(v.body.credit.state, 'verified');
    const list = await call(on, 'GET', '/api/cleanup');
    assert.equal(list.status, 200);
    assert.match(list.body.dataNotice, /SYNTHETIC/);
    assert.equal(list.body.totals.verifiedKg, 20);
    assert.match(list.body.labels.notEpr, /EPR/);
  });

  test('meta reports the switch and labels; off hides every cleanup route', async () => {
    const m = (await call(on, 'GET', '/api/meta')).body;
    assert.equal(m.cleanupCredits.enabled, true);
    assert.equal(m.cleanupCredits.siteFactor.value, 1);
    assert.match(m.cleanupCredits.siteFactor.label, /placeholder/);
    assert.equal((await call(off, 'GET', '/api/meta')).body.cleanupCredits.enabled, false);
    assert.equal((await call(off, 'GET', '/api/cleanup')).status, 404);
    assert.equal((await call(off, 'POST', '/api/cleanup/lots', { wardCode })).status, 404);
  });

  test('receipt and resolve need the operator token; collection does not', async () => {
    assert.equal((await call(guarded, 'POST', '/api/cleanup/lots/1/receipt', {})).status, 401);
    assert.equal((await call(guarded, 'POST', '/api/cleanup/lots/1/resolve', {})).status, 401);
    const lotRes = await call(guarded, 'POST', '/api/cleanup/lots',
      { wardCode, wasteKind: 'multilayer_packaging', collectedKg: 5, collectedAt: COLLECTED.toISOString() });
    assert.equal(lotRes.status, 201);
  });
});
