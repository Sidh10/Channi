// Photo scan -> contamination estimate -> lot (decisions.md D24). The vision model is stubbed: these
// tests check our arithmetic, storage and guards, not any model's accuracy.
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { createApp } from '../src/app.js';
import { DEMO_SAMPLES, estimateContamination, plainLabel, setVisionClient } from '../src/photoScan.js';
import { classifyContamination } from '../src/banding.js';

let server;
let base;

before(async () => {
  await pool.query(
    `TRUNCATE stub_payout_shares, stub_payouts, credit_events, credits, lots, photo_scans, audit_flags, ward_audit_scores, audit_runs,
              ward_tonnage_logs, wards RESTART IDENTITY CASCADE`
  );
  await pool.query(`INSERT INTO wards (ward_code, name) VALUES ('TEST-PS', 'photo scan test ward')`);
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

const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function stubVision(payload, extra = {}) {
  const calls = [];
  setVisionClient({
    beta: {
      messages: {
        create: async (req) => {
          calls.push(req);
          return { model: 'stub-model', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(payload) }], ...extra };
        },
      },
    },
  });
  return calls;
}

test('contamination is the share of counted items outside the declared stream, by count', () => {
  const e = estimateContamination([
    { label: 'bottle', category: 'plastic', count: 6 },
    { label: 'food', category: 'organic', count: 3 },
    { label: 'can', category: 'metal', count: 1 },
  ], 'plastic');
  assert.equal(e.contaminationPct, 40);
  assert.equal(e.itemsCounted, 10);
  assert.equal(e.itemsOutsideStream, 4);
  assert.throws(() => estimateContamination([], 'plastic'), /no items/);
  assert.throws(() => estimateContamination([{ category: 'plastic', count: 1 }], 'organic'), /stream must be/);
  assert.throws(() => estimateContamination([{ category: 'nuclear', count: 1 }], 'plastic'), /invalid item/);
  assert.throws(() => estimateContamination([{ category: 'plastic', count: 0 }], 'plastic'), /invalid item/);
});

test('labels never show polymer names (D2)', () => {
  assert.equal(plainLabel('PET bottle', 'plastic'), 'plastic item');
  assert.equal(plainLabel('HDPE milk jug', 'plastic'), 'plastic item');
  assert.equal(plainLabel('polypropylene tub', 'plastic'), 'plastic item');
  assert.equal(plainLabel('#2 container', 'plastic'), 'plastic item');
  assert.equal(plainLabel('plastic bottle', 'plastic'), 'plastic bottle');
  assert.equal(plainLabel('carpet', 'textile'), 'carpet');
  assert.equal(plainLabel('', 'paper'), 'paper item');
});

test('two lots citing the same scan at once: one wins, the other gets 409', async () => {
  const scan = await post('/api/scan/sample', { sampleId: 'cardboard' });
  const [a, b] = await Promise.all([
    post('/api/lots', { wardCode: 'TEST-PS', weightKg: 10, photoScanId: scan.body.scanId }),
    post('/api/lots', { wardCode: 'TEST-PS', weightKg: 10, photoScanId: scan.body.scanId }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
});

test('the bundled samples cover all three bands', () => {
  const bands = new Set(DEMO_SAMPLES.map((s) => classifyContamination(estimateContamination(s.items, s.stream).contaminationPct).band));
  assert.deepEqual([...bands].sort(), ['clean', 'heavily_contaminated', 'mixed']);
});

test('a sample scan is stored and a lot can cite it once; the scan, not the caller, sets the estimate', async () => {
  const scan = await post('/api/scan/sample', { sampleId: 'mixed-bin' });
  assert.equal(scan.status, 201);
  assert.equal(scan.body.source, 'demo_sample');
  assert.equal(scan.body.contaminationPct, 45);

  const mismatch = await post('/api/lots', { wardCode: 'TEST-PS', weightKg: 100, contaminationPct: 5, photoScanId: scan.body.scanId });
  assert.equal(mismatch.status, 400);

  const lot = await post('/api/lots', { wardCode: 'TEST-PS', weightKg: 100, photoScanId: scan.body.scanId });
  assert.equal(lot.status, 201);
  assert.equal(lot.body.lot.contamination_pct, 45);
  assert.equal(lot.body.lot.band, 'heavily_contaminated');
  assert.equal(lot.body.lot.photo_scan_id, scan.body.scanId);
  assert.equal(lot.body.credit.credit_value, 10);

  const again = await post('/api/lots', { wardCode: 'TEST-PS', weightKg: 100, photoScanId: scan.body.scanId });
  assert.equal(again.status, 409);

  const credits = await (await fetch(`${base}/api/credits`)).json();
  assert.equal(credits.credits.at(-1).photo_scan_source, 'demo_sample');
});

test('photo scans are immutable', async () => {
  await assert.rejects(pool.query(`UPDATE photo_scans SET contamination_pct = 0`), /immutable/);
  await assert.rejects(pool.query(`DELETE FROM photo_scans`), /immutable/);
});

test('an uploaded photo is scored from the vision model item list and stored with its hash', async () => {
  const calls = stubVision({
    not_waste_photo: false,
    items: [
      { label: 'plastic bottle', category: 'plastic', count: 17 },
      { label: 'banana peel', category: 'organic', count: 3 },
    ],
  });
  const r = await post('/api/scan/photo', { imageBase64: PNG_1PX, mediaType: 'image/png', stream: 'plastic' });
  assert.equal(r.status, 201);
  assert.equal(r.body.source, 'vision_llm');
  assert.equal(r.body.contaminationPct, 15);
  assert.equal(r.body.model, 'stub-model');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].messages[0].content[0].source.data, PNG_1PX);
  const { rows } = await pool.query('SELECT image_sha256 FROM photo_scans WHERE id = $1', [r.body.scanId]);
  assert.match(rows[0].image_sha256, /^[0-9a-f]{64}$/);
});

test('photo upload rejects bad input and non-waste photos, and reports a missing model as 503', async () => {
  stubVision({ not_waste_photo: true, items: [] });
  assert.equal((await post('/api/scan/photo', { imageBase64: PNG_1PX, mediaType: 'image/png', stream: 'plastic' })).status, 400);
  assert.equal((await post('/api/scan/photo', { imageBase64: 'data:image/png;base64,xx', mediaType: 'image/png', stream: 'plastic' })).status, 400);
  assert.equal((await post('/api/scan/photo', { imageBase64: PNG_1PX, mediaType: 'image/bmp', stream: 'plastic' })).status, 400);
  assert.equal((await post('/api/scan/photo', { imageBase64: PNG_1PX, mediaType: 'image/png', stream: 'organic' })).status, 400);

  stubVision({}, { stop_reason: 'refusal', content: [] });
  assert.equal((await post('/api/scan/photo', { imageBase64: PNG_1PX, mediaType: 'image/png', stream: 'plastic' })).status, 503);

  setVisionClient({ beta: { messages: { create: async () => { throw new Error('Could not resolve authentication method. Expected either apiKey or authToken to be set.'); } } } });
  const r = await post('/api/scan/photo', { imageBase64: PNG_1PX, mediaType: 'image/png', stream: 'plastic' });
  assert.equal(r.status, 503);
  assert.match(r.body.error, /sample lot/);
});
