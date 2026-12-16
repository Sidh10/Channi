// Stage hardening (decisions.md D30): with no network, no credentials, or uploads switched off, the
// photo upload fails fast with a 503 that points to the samples, and the samples still work.
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { pool } from '../src/db.js';
import { createApp } from '../src/app.js';
import { setVisionClient, visionClientOptions } from '../src/photoScan.js';

const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
let server;
let base;
let hanging;
let staticServer;
let staticBase;

before(async () => {
  await pool.query(
    `TRUNCATE stub_payout_shares, stub_payouts, credit_events, credits, lots, photo_scans, audit_flags, ward_audit_scores, audit_runs,
              ward_tonnage_logs, wards RESTART IDENTITY CASCADE`
  );
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  // A "venue network" that accepts the connection and never answers.
  hanging = http.createServer(() => {}).listen(0);
  const dir = await mkdtemp(path.join(tmpdir(), 'chhanni-dist-'));
  await writeFile(path.join(dir, 'index.html'), '<!doctype html><title>dash</title>');
  staticServer = createApp({ staticDir: dir }).listen(0);
  staticBase = `http://127.0.0.1:${staticServer.address().port}`;
});

after(async () => {
  setVisionClient(undefined);
  delete process.env.PHOTO_UPLOAD;
  server?.close();
  staticServer?.close();
  hanging?.closeAllConnections();
  hanging?.close();
  await pool.end();
});

const post = async (p, body) => {
  const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const upload = () => post('/api/scan/photo', { imageBase64: PNG_1PX, mediaType: 'image/png', stream: 'plastic' });

test('the vision client fails fast: short timeout, no retries', () => {
  const o = visionClientOptions();
  assert.equal(o.maxRetries, 0);
  assert.ok(o.timeout <= 30000, `timeout ${o.timeout} ms`);
});

test('no network: upload returns 503 quickly and says to use a sample', async () => {
  setVisionClient(new Anthropic({ apiKey: 'test', baseURL: 'http://127.0.0.1:9', maxRetries: 0, timeout: 2000 }));
  const t = Date.now();
  const r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /Could not reach the vision model.*sample/);
  assert.ok(Date.now() - t < 3000);
});

test('network that never answers: upload times out with a 503, not a hang', async () => {
  setVisionClient(new Anthropic({
    apiKey: 'test', baseURL: `http://127.0.0.1:${hanging.address().port}`, maxRetries: 0, timeout: 500,
  }));
  const t = Date.now();
  const r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /did not answer.*sample/);
  assert.ok(Date.now() - t < 3000);
});

test('PHOTO_UPLOAD=off: upload refused before any model call, meta tells the dashboard, samples still work', async () => {
  let called = false;
  setVisionClient({ beta: { messages: { create: async () => { called = true; } } } });
  process.env.PHOTO_UPLOAD = 'off';
  try {
    const r = await upload();
    assert.equal(r.status, 503);
    assert.match(r.body.error, /offline mode.*sample/);
    assert.equal(called, false);
    const meta = await (await fetch(`${base}/api/meta`)).json();
    assert.equal(meta.photoUpload.enabled, false);
    const s = await post('/api/scan/sample', { sampleId: 'mixed-bin' });
    assert.equal(s.status, 201);
    assert.equal(s.body.contaminationPct, 45);
  } finally {
    delete process.env.PHOTO_UPLOAD;
  }
  assert.equal((await (await fetch(`${base}/api/meta`)).json()).photoUpload.enabled, true);
});

test('a built dashboard is served from the API port; API routes still win', async () => {
  const page = await fetch(`${staticBase}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title>dash<\/title>/);
  const deep = await fetch(`${staticBase}/some/client/route`);
  assert.match(await deep.text(), /<title>dash<\/title>/);
  const health = await fetch(`${staticBase}/api/health`);
  assert.equal((await health.json()).ok, true);
  const missing = await fetch(`${staticBase}/api/nope`);
  assert.equal(missing.status, 404);
  assert.equal((await fetch(`${base}/`)).status, 404, 'no static dir: nothing served at /');
});
