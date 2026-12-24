// SWM 2026 source stream and picker ID on lots, and lot lookup by code for the QR label
// (decisions.md D39, migration 013; tasklist T7, T8). SYNTHETIC data only. The QR label is a
// pointer to the lot's record, not a custody trail (SPEC "Out of scope").
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { seedSynthetic } from '../src/syntheticData.js';
import { submitLot, parsePickerId, SWM_STREAMS } from '../src/lots.js';

const PARAMS = { n_wards: 8, n_days: 28, city_daily_total_t: 1000 };
const SEED = 11;
const SCAN = '2026-07-10T10:00:00+05:30';

let server;
let base;
let ward;
const call = async (method, path, body) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

before(async () => {
  await seedSynthetic(pool, { seed: SEED, params: PARAMS, fresh: true });
  ward = (await pool.query('SELECT ward_code FROM wards ORDER BY ward_code LIMIT 1')).rows[0].ward_code;
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  server?.close();
  await pool.query(
    `TRUNCATE stub_payout_shares, stub_payouts, credit_events, credits, mrf_receipts, lots, photo_scans, audit_flags,
              ward_audit_scores, audit_runs, ward_tonnage_logs, wards RESTART IDENTITY CASCADE`
  );
  await pool.end();
});

test('the four SWM Rules 2026 source streams, dry by default', async () => {
  assert.deepEqual(Object.keys(SWM_STREAMS), ['wet', 'dry', 'sanitary', 'special_care']);
  const r = await submitLot(pool, { wardCode: ward, weightKg: 100, contaminationPct: 5, scannedAt: SCAN });
  assert.equal(r.lot.swm_stream, 'dry');
  assert.equal(r.lot.picker_id, null);
  assert.equal(r.payout.collector_ref, 'SYN-COLLECTOR-01');
});

test('stream and picker ID are stored; the picker ID receives the simulated payout when no collector is named', async () => {
  const r = await submitLot(pool, {
    wardCode: ward, weightKg: 120, contaminationPct: 5, scannedAt: SCAN, swmStream: 'dry', pickerId: 'syn-wp-0007',
  });
  assert.equal(r.lot.swm_stream, 'dry');
  assert.equal(r.lot.picker_id, 'SYN-WP-0007'); // normalised to upper case
  assert.equal(r.lot.collector_ref, 'SYN-WP-0007');
  assert.equal(r.payout.collector_ref, 'SYN-WP-0007');
  // An explicit collector still wins (the picker may hand the lot to an aggregator).
  const s = await submitLot(pool, {
    wardCode: ward, weightKg: 120, contaminationPct: 5, scannedAt: SCAN, pickerId: 'SYN-WP-0008', collectorRef: 'SYN-COLLECTOR-02',
  });
  assert.equal(s.lot.picker_id, 'SYN-WP-0008');
  assert.equal(s.payout.collector_ref, 'SYN-COLLECTOR-02');
});

test('bad stream or picker ID is a 400 and writes nothing', async () => {
  const before = Number((await pool.query('SELECT count(*) FROM lots')).rows[0].count);
  for (const body of [
    { swmStream: 'plastic' },
    { swmStream: 'DRY ' },
    { pickerId: 'a b' },
    { pickerId: 'X' },
    { pickerId: 'A'.repeat(33) },
    { pickerId: 42 },
    // Real names and personal details had the right shape for migration 013's check (D39 amendment).
    { pickerId: 'Ramesh' },
    { pickerId: 'RAMESH-KUMAR' },
    { pickerId: '9876543210' },
  ]) {
    const r = await call('POST', '/api/lots', { wardCode: ward, weightKg: 50, contaminationPct: 5, scannedAt: SCAN, ...body });
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  assert.equal(Number((await pool.query('SELECT count(*) FROM lots')).rows[0].count), before);
});

test('picker ID accepts only SYN-WP- and 4-6 digits; names and personal details are refused', () => {
  for (const [input, want] of [['SYN-WP-0001', 'SYN-WP-0001'], [' syn-wp-0042 ', 'SYN-WP-0042'], ['SYN-WP-123456', 'SYN-WP-123456'],
    [undefined, null], [null, null], ['', null]]) {
    assert.equal(parsePickerId(input), want, String(input));
  }
  for (const bad of [
    'Ramesh', 'RAMESH', 'RAMESH-KUMAR', 'Sunita Devi', // names
    '9876543210', '+91-98765-43210', // phone numbers
    '1234-5678-9012', '123456789012', // ID-card style numbers
    'ramesh@example.com', 'SYN-WP-RAMESH', 'SYN-WP-RAMESH-01', 'SYN-WP-001', 'SYN-WP-1234567', 'WP-0001', 'SYN-WP-0001-X',
    'SYN-COLLECTOR-01',
  ]) {
    assert.throws(() => parsePickerId(bad), { status: 400, message: /SYN-WP-/ }, bad);
  }
});

test('the database refuses a new lot whose picker ID is a name (migration 016)', async () => {
  const wardId = (await pool.query('SELECT id FROM wards WHERE ward_code = $1', [ward])).rows[0].id;
  const client = await pool.connect();
  try {
    const insert = async (code, picker) => {
      await client.query('SAVEPOINT p');
      try {
        await client.query(
          `INSERT INTO lots (lot_code, ward_id, weight_kg, band, band_source, contamination_pct, collector_ref, data_origin, scanned_at, picker_id)
           VALUES ($1, $2, 10, 'clean', 'mock_rule_based', 5, 'SYN-COLLECTOR-01', 'synthetic', $3, $4)`, [code, wardId, SCAN, picker]);
      } finally {
        await client.query('ROLLBACK TO SAVEPOINT p');
      }
    };
    await client.query('BEGIN');
    await insert('LOT-DBCHECK-OK', 'SYN-WP-0099'); // the same row with a synthetic ID is accepted
    for (const name of ['RAMESH', 'RAMESH-KUMAR', '9876543210', 'SYN-WP-RAMESH']) {
      await assert.rejects(insert(`LOT-DBCHECK-${name}`, name), { code: '23514' }, name);
    }
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});

test('the database refuses a bad stream or picker ID and freezes code, stream and picker ID', async () => {
  const lot = (await submitLot(pool, { wardCode: ward, weightKg: 60, contaminationPct: 5, scannedAt: SCAN, pickerId: 'SYN-WP-0001' })).lot;
  await assert.rejects(pool.query(`UPDATE lots SET swm_stream = 'plastic' WHERE id = $1`, [lot.id]), { code: '23514' });
  for (const [col, val] of [['swm_stream', 'wet'], ['picker_id', 'SYN-WP-0002'], ['lot_code', 'LOT-OTHER']]) {
    await assert.rejects(pool.query(`UPDATE lots SET ${col} = $2 WHERE id = $1`, [lot.id, val]), { code: '23514' }, col);
  }
  await assert.rejects(pool.query(`UPDATE lots SET picker_id = 'bad id' WHERE id = $1`, [lot.id]), { code: '23514' });
});

test('GET /api/lots/by-code/:code resolves a QR label to the lot, its credit and receipt state', async () => {
  const made = await call('POST', '/api/lots', {
    wardCode: ward, weightKg: 250, contaminationPct: 12, scannedAt: SCAN, swmStream: 'dry', pickerId: 'SYN-WP-0042',
  });
  assert.equal(made.status, 201);
  const code = made.body.lot.lot_code;
  const r = await call('GET', `/api/lots/by-code/${encodeURIComponent(code)}`);
  assert.equal(r.status, 200);
  assert.match(r.body.dataNotice, /SYNTHETIC/);
  assert.match(r.body.label, /not a custody/i);
  const l = r.body.lot;
  assert.equal(l.lot_code, code);
  assert.equal(l.ward_code, ward);
  assert.equal(l.swm_stream, 'dry');
  assert.equal(l.picker_id, 'SYN-WP-0042');
  assert.equal(l.band, 'mixed');
  assert.equal(l.state, 'pending');
  assert.equal(l.mrf_receipt, null);
  assert.equal(l.credit_id, made.body.credit.id);
  // Lower case (a hand-typed code) resolves too.
  assert.equal((await call('GET', `/api/lots/by-code/${code.toLowerCase()}`)).body.lot.lot_code, code);
  assert.equal((await call('GET', '/api/lots/by-code/LOT-NOPE-00000000')).status, 404);
  assert.equal((await call('GET', `/api/lots/by-code/${encodeURIComponent("x'; drop")}`)).status, 400);
});

test('credits list carries stream and picker ID for the ledger', async () => {
  const r = await call('GET', '/api/credits');
  const withPicker = r.body.credits.find((c) => c.picker_id === 'SYN-WP-0042');
  assert.ok(withPicker);
  assert.equal(withPicker.swm_stream, 'dry');
});

test('/api/meta lists the streams and the picker-ID label', async () => {
  const r = await call('GET', '/api/meta');
  assert.deepEqual(Object.keys(r.body.placeholders.swmStreams.values), ['wet', 'dry', 'sanitary', 'special_care']);
  assert.match(r.body.placeholders.pickerId.label, /synthetic/i);
  assert.match(r.body.placeholders.lotLabel.label, /not a custody/i);
});
