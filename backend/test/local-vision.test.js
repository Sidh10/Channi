// Photo upload through a local open model served by Ollama (decisions.md D44). A small HTTP server
// stands in for Ollama (no model, no GPU): these tests check our request, parsing, fallbacks and
// labels, never the model's accuracy. The real model was not run in CI or the cloud build.
import { test, after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pool } from '../src/db.js';
import { createApp } from '../src/app.js';
import { DEFAULT_LOCAL_MODEL, LOCAL_VISION_PROMPT, resetVisionState, setGeminiFetch, visionKeySet, visionModel, visionProvider, visionTimeoutMs } from '../src/photoScan.js';

const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const ENV_KEYS = ['GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'VISION_PROVIDER', 'OLLAMA_HOST', 'LOCAL_VISION_MODEL',
  'LOCAL_VISION_KEEP_ALIVE', 'VISION_TIMEOUT_MS', 'VISION_CACHE_DIR', 'PHOTO_UPLOAD'];
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

const ITEMS = {
  not_waste_photo: false,
  items: [
    { label: 'plastic bottle', category: 'plastic', count: 8 },
    { label: 'PET bottle', category: 'plastic', count: 4 },
    { label: 'food scraps', category: 'organic', count: 4 },
  ],
};

// Fake Ollama: records each /api/chat request and answers with whatever `reply` says.
let reply;
const calls = [];
let ollama;
let server;
let base;
let hanging;
let deadPort;

before(async () => {
  await pool.query(
    `TRUNCATE stub_payout_shares, stub_payouts, credit_events, credits, lots, photo_scans, audit_flags, ward_audit_scores, audit_runs,
              ward_tonnage_logs, wards RESTART IDENTITY CASCADE`
  );
  ollama = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, body: JSON.parse(raw || '{}') });
      const { status, body } = reply();
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
  }).listen(0);
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  hanging = http.createServer(() => {}).listen(0);
  // A port with nothing listening: bind one, note it, close it.
  const tmp = http.createServer().listen(0);
  deadPort = tmp.address().port;
  await new Promise((r) => { tmp.close(r); });
});

beforeEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.VISION_PROVIDER = 'local';
  process.env.OLLAMA_HOST = `http://127.0.0.1:${ollama.address().port}`;
  process.env.VISION_CACHE_DIR = 'off';
  setGeminiFetch(async () => { throw new Error('Gemini must not be called when VISION_PROVIDER=local'); });
  resetVisionState();
  calls.length = 0;
  reply = () => ({ status: 200, body: { model: DEFAULT_LOCAL_MODEL, message: { role: 'assistant', content: JSON.stringify(ITEMS) }, done: true } });
});

after(async () => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  setGeminiFetch(undefined);
  resetVisionState();
  server?.close();
  ollama?.close();
  hanging?.closeAllConnections();
  hanging?.close();
  await pool.end();
});

const post = async (p, body) => {
  const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const upload = (extra = {}) => post('/api/scan/photo', { imageBase64: PNG_1PX, mediaType: 'image/png', stream: 'plastic', ...extra });

test('provider: local only when asked for (VISION_PROVIDER=local or ollama), never picked automatically', () => {
  assert.equal(visionProvider(), 'local');
  process.env.VISION_PROVIDER = 'Ollama';
  assert.equal(visionProvider(), 'local');
  delete process.env.VISION_PROVIDER;
  assert.equal(visionProvider(), 'claude');
  process.env.GEMINI_API_KEY = 'k';
  assert.equal(visionProvider(), 'gemini', 'Gemini stays the default when its key is set');
  process.env.VISION_PROVIDER = 'local';
  assert.equal(visionProvider(), 'local');
  assert.equal(visionKeySet(), true, 'no key needed');
  assert.equal(visionModel(), DEFAULT_LOCAL_MODEL);
  process.env.LOCAL_VISION_MODEL = 'qwen3-vl:2b-instruct';
  assert.equal(visionModel(), 'qwen3-vl:2b-instruct');
});

test('timeout: 60 s by default for the local model, 20 s for the cloud ones, VISION_TIMEOUT_MS wins', () => {
  assert.equal(visionTimeoutMs('local'), 60000);
  assert.equal(visionTimeoutMs('gemini'), 20000);
  assert.equal(visionTimeoutMs('claude'), 20000);
  process.env.VISION_TIMEOUT_MS = '5000';
  assert.equal(visionTimeoutMs('local'), 5000);
});

test('an upload goes to Ollama /api/chat with the image, the prompt and the item schema, and is scored', async () => {
  const r = await upload();
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.source, 'vision_llm');
  assert.equal(r.body.provider, 'local');
  assert.equal(r.body.model, DEFAULT_LOCAL_MODEL);
  assert.equal(r.body.contaminationPct, 25, '4 of 16 items are not plastic');
  assert.match(r.body.sourceLabel, /local open model via Ollama, qwen3-vl:4b-instruct/);
  assert.match(r.body.sourceLabel, /not a trained or validated waste classifier/);
  assert.ok(r.body.items.every((it) => !/PET/.test(it.label)), 'polymer names are filtered (D2)');

  assert.equal(calls.length, 1);
  const c = calls[0];
  assert.equal(c.method, 'POST');
  assert.equal(c.url, '/api/chat');
  assert.equal(c.body.model, DEFAULT_LOCAL_MODEL);
  assert.equal(c.body.stream, false);
  assert.deepEqual(c.body.options, { temperature: 0, repeat_penalty: 1.15, num_predict: 1024 });
  assert.equal(c.body.keep_alive, '30m');
  assert.equal(c.body.messages.length, 1);
  assert.deepEqual(c.body.messages[0].images, [PNG_1PX]);
  assert.match(c.body.messages[0].content, /Never name a polymer/);
  assert.match(c.body.messages[0].content, /including clean, new or neatly sorted ones/, 'local prompt counts clean recyclables');
  assert.equal(c.body.messages[0].content, LOCAL_VISION_PROMPT);
  assert.deepEqual(c.body.format.properties.items.items.properties.category.enum,
    ['plastic', 'paper', 'metal', 'glass', 'organic', 'textile', 'other']);

  const { rows } = await pool.query('SELECT source, model FROM photo_scans WHERE id = $1', [r.body.scanId]);
  assert.deepEqual(rows[0], { source: 'vision_llm', model: DEFAULT_LOCAL_MODEL });
});

test('/api/meta reports the local provider, its model, no key needed and the 60 s timeout', async () => {
  const meta = await (await fetch(`${base}/api/meta`)).json();
  assert.equal(meta.photoUpload.provider, 'local');
  assert.equal(meta.photoUpload.model, DEFAULT_LOCAL_MODEL);
  assert.equal(meta.photoUpload.keySet, true);
  assert.equal(meta.photoUpload.timeoutSeconds, 60);
});

test('Ollama not running: a 503 at once that says so and points to the samples', async () => {
  process.env.OLLAMA_HOST = `http://127.0.0.1:${deadPort}`;
  const t = Date.now();
  const r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /Could not reach the local vision model/);
  assert.match(r.body.error, /ollama serve/);
  assert.match(r.body.error, /sample/);
  assert.ok(Date.now() - t < 2000);
});

test('model not pulled: a 503 that gives the ollama pull command', async () => {
  reply = () => ({ status: 404, body: { error: "model 'qwen3-vl:4b-instruct' not found" } });
  const r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /ollama pull qwen3-vl:4b-instruct/);
});

test('other Ollama errors (for example out of memory) are a 503 with its short message', async () => {
  reply = () => ({ status: 500, body: { error: 'model requires more system memory than is available' } });
  const r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /Local vision model request failed \(500: model requires more system memory/);
  assert.match(r.body.error, /sample/);
});

test('a model that never answers times out within VISION_TIMEOUT_MS', async () => {
  process.env.OLLAMA_HOST = `http://127.0.0.1:${hanging.address().port}`;
  process.env.VISION_TIMEOUT_MS = '300';
  const t = Date.now();
  const r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /did not answer within 1 s/);
  assert.ok(Date.now() - t < 3000);
});

test('an answer cut off at num_predict (a looping model) is a 503, never a partial estimate', async () => {
  const looping = `{"items":[${Array(60).fill('{"label":"plastic bottle","category":"plastic","count":1}').join(',')}`;
  reply = () => ({ status: 200, body: { message: { role: 'assistant', content: looping }, done: true, done_reason: 'length' } });
  const r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /ran too long and was cut off/);
});

test('empty, unreadable or off-schema answers never become an estimate', async () => {
  reply = () => ({ status: 200, body: { message: { role: 'assistant', content: '' } } });
  assert.equal((await upload()).status, 503);
  reply = () => ({ status: 200, body: { message: { role: 'assistant', content: 'a bottle, some food' } } });
  const r2 = await upload();
  assert.equal(r2.status, 503);
  assert.match(r2.body.error, /unreadable answer/);
  reply = () => ({ status: 200, body: { message: { content: JSON.stringify({ not_waste_photo: false, items: [{ label: 'x', category: 'polymer', count: 2 }] }) } } });
  assert.equal((await upload()).status, 400);
  reply = () => ({ status: 200, body: { message: { content: JSON.stringify({ not_waste_photo: true, items: [] }) } } });
  const r4 = await upload();
  assert.equal(r4.status, 400);
  assert.match(r4.body.error, /does not look like a waste lot/);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM photo_scans');
  assert.equal(rows[0].n, 1, 'only the scored upload from the earlier test was stored');
});

test('saved answers are kept per model: the same photo is not sent to Ollama twice', async () => {
  process.env.VISION_CACHE_DIR = await mkdtemp(path.join(tmpdir(), 'chhanni-local-cache-'));
  const other = Buffer.from('another photo for the local cache test').toString('base64');
  const first = await upload({ imageBase64: other });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.cached, false);
  const again = await upload({ imageBase64: other });
  assert.equal(again.status, 201);
  assert.equal(again.body.cached, true);
  assert.match(again.body.sourceLabel, /saved answer for this exact photo/);
  assert.equal(calls.length, 1);
  const files = await readdir(process.env.VISION_CACHE_DIR);
  assert.equal(files.length, 1);
  assert.match(files[0], /^qwen3-vl_4b-instruct-/);
});

test('PHOTO_UPLOAD=off still refuses before any model call', async () => {
  process.env.PHOTO_UPLOAD = 'off';
  const r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /offline mode/);
  assert.equal(calls.length, 0);
});
