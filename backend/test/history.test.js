// Own-history check through the HTTP API and the real engine (decisions.md D28, D29), on a small
// SYNTHETIC dataset with 6 seeded past windows. Not calibrated to the CRDT figure; fine for a test.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { seedSynthetic } from '../src/syntheticData.js';

const PARAMS = { n_wards: 12, n_days: 28, city_daily_total_t: 3000 };
const SEED = 21;

let server;
let base;
const call = async (method, path, body) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
};

let seeded;
before(async () => {
  seeded = await seedSynthetic(pool, { seed: SEED, params: PARAMS, fresh: true, history: { n_windows: 6 } });
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  server?.close();
  await pool.query(
    `TRUNCATE stub_payout_shares, stub_payouts, credit_events, credits, lots, photo_scans, audit_flags, ward_audit_scores, audit_runs,
              ward_tonnage_logs, wards RESTART IDENTITY CASCADE`
  );
  await pool.end();
});

describe('own-history check through the API', () => {
  it('seeds past windows after the window, so the window keeps ids 1..N', async () => {
    assert.ok(seeded.historyLogs > 5 * seeded.logs);
    assert.equal(seeded.history.periodEnd, '2026-07-05');
    const { rows } = await pool.query(
      `SELECT max(id) FILTER (WHERE entry_date >= '2026-07-06')::int AS win_max,
              min(id) FILTER (WHERE entry_date < '2026-07-06')::int AS hist_min,
              bool_or(is_injected_tamper) AS any_tamper, array_agg(DISTINCT data_origin) AS origins
       FROM ward_tonnage_logs`
    );
    assert.equal(rows[0].win_max, seeded.logs);
    assert.equal(rows[0].hist_min, seeded.logs + 1);
    assert.equal(rows[0].any_tamper, false);
    assert.deepEqual(rows[0].origins, ['synthetic']);
  });

  it('meta reports the audit window (latest 28 days) and the whole log range', async () => {
    const { body } = await call('GET', '/api/meta');
    assert.deepEqual(body.logWindow, { start: '2026-07-06', end: '2026-08-02' });
    assert.deepEqual(body.logRange, { start: seeded.history.periodStart, end: '2026-08-02' });
  });

  it('the default audit covers only the latest window and runs the history check', async () => {
    const { status, body } = await call('POST', '/api/audit/run', {});
    assert.equal(status, 201);
    assert.equal(body.periodStart, '2026-07-06');
    assert.equal(body.periodEnd, '2026-08-02');
    assert.deepEqual(body.flaggedWards, []);
    const latest = (await call('GET', '/api/audit/latest')).body;
    assert.ok(latest.wards.every((w) => w.metrics.history.applicable && w.metrics.history.windows_used === 6));
  });

  it('phantom trips that look genuine are flagged by the history check alone, before anything is tradable', async () => {
    const inj = await call('POST', '/api/demo/inject', { wardCode: 'SYN-W05', kind: 'pad' });
    assert.equal(inj.status, 201);
    assert.equal(inj.body.sizing.fraction, 0.5);
    const { rows } = await pool.query(
      `SELECT min(entry_date)::text AS first FROM ward_tonnage_logs WHERE is_injected_tamper`
    );
    assert.ok(rows[0].first >= '2026-07-06', 'phantom entries land only in the audit window');
    const run = (await call('POST', '/api/audit/run', {})).body;
    assert.deepEqual(run.flaggedWards, ['SYN-W05']);
    const latest = (await call('GET', '/api/audit/latest')).body;
    const w = latest.wards.find((x) => x.ward_code === 'SYN-W05');
    assert.deepEqual(w.flags.map((f) => f.check_type), ['history']);
    assert.ok(w.metrics.history.ratio_to_forecast > 1.3);
  });

  it('pad only spreads over the window (no single-day placement)', async () => {
    const r = await call('POST', '/api/demo/inject', { wardCode: 'SYN-W05', kind: 'pad', placement: 'last_day' });
    assert.equal(r.status, 400);
  });
});
