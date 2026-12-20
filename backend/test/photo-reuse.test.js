// One uploaded photo backs at most one lot (decisions.md D32, weakness review item 7). The vision
// model is stubbed; these tests check the guard, not any model.
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { createApp } from '../src/app.js';
import { setVisionClient } from '../src/photoScan.js';

let server;
let base;

before(async () => {
  await pool.query(
    `TRUNCATE stub_payout_shares, stub_payouts, credit_events, credits, lots, photo_scans, audit_flags, ward_audit_scores, audit_runs,
              ward_tonnage_logs, wards RESTART IDENTITY CASCADE`
  );
  await pool.query(`INSERT INTO wards (ward_code, name) VALUES ('TEST-PR', 'photo reuse test ward')`);
  setVisionClient({
    beta: { messages: { create: async () => ({
      model: 'stub-model', stop_reason: 'end_turn',
      content: [{ type: 'text', text: JSON.stringify({ items: [{ label: 'plastic bottle', category: 'plastic', count: 19 }, { label: 'banana peel', category: 'organic', count: 1 }] }) }],
    }) } },
  });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server?.close();
  await pool.end();
});

const post = async (path, body) => {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const PHOTO_A = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const PHOTO_B = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C9AAAAASUVORK5CYII=';
const upload = (imageBase64) => post('/api/scan/photo', { imageBase64, mediaType: 'image/png', stream: 'plastic' });
const lot = (photoScanId) => post('/api/lots', { wardCode: 'TEST-PR', weightKg: 100, photoScanId });

test('a photo that already backs a lot cannot back another, even through a new scan', async () => {
  const first = await upload(PHOTO_A);
  assert.equal(first.status, 201);
  assert.equal((await lot(first.body.scanId)).status, 201);

  const again = await upload(PHOTO_A);
  assert.equal(again.status, 409);
  assert.match(again.body.error, /already backs lot/);
});

test('a different photo still works', async () => {
  const other = await upload(PHOTO_B);
  assert.equal(other.status, 201);
  assert.equal((await lot(other.body.scanId)).status, 201);
});

test('the database refuses a second lot for the same image even if the scan check is bypassed', async () => {
  const { rows: [{ image_sha256: sha }] } = await pool.query(
    `SELECT s.image_sha256 FROM lots l JOIN photo_scans s ON s.id = l.photo_scan_id WHERE s.source = 'vision_llm' ORDER BY l.id LIMIT 1`);
  const { rows: [{ id }] } = await pool.query(
    `INSERT INTO photo_scans (source, declared_stream, contamination_pct, items, model, image_sha256)
     VALUES ('vision_llm', 'plastic', 5, '[]', 'stub-model', $1) RETURNING id`, [sha]);
  const r = await lot(id);
  assert.equal(r.status, 409);
  assert.match(r.body.error, /already backs/);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM lots WHERE photo_image_sha256 = $1', [sha]);
  assert.equal(rows[0].n, 1);
});

test('an unused photo can be scanned again (no lot yet), e.g. after a mistaken stream', async () => {
  const PHOTO_C = PHOTO_B.replace('C9A', 'C9B');
  assert.equal((await upload(PHOTO_C)).status, 201);
  assert.equal((await upload(PHOTO_C)).status, 201);
});

test('illustrated samples are not photos: the same sample may back several demo lots', async () => {
  for (let i = 0; i < 2; i++) {
    const s = await post('/api/scan/sample', { sampleId: 'cardboard' });
    assert.equal(s.status, 201);
    assert.equal((await lot(s.body.scanId)).status, 201);
  }
});
