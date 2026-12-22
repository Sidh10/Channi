// Photo upload through Gemini (decisions.md D31). The Gemini API is stubbed (a fake fetch) or pointed at
// a local dead/hanging address: these tests check our request, parsing, fallbacks and cache, never
// the model's accuracy, and they never reach Google.
import { test, after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pool } from '../src/db.js';
import { createApp } from '../src/app.js';
import { GEMINI_MODEL, resetVisionState, setGeminiFetch, visionKeySet, visionProvider } from '../src/photoScan.js';

const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
// A different valid base64 "image" so cache tests don't collide with the 1-pixel PNG.
const OTHER_IMG = Buffer.from('not really a jpeg, but bytes are bytes').toString('base64');
const ENV_KEYS = ['GEMINI_API_KEY', 'VISION_PROVIDER', 'GEMINI_BASE_URL', 'VISION_TIMEOUT_MS', 'VISION_CACHE_DIR', 'PHOTO_UPLOAD'];
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

let server;
let base;
let hanging;

before(async () => {
  await pool.query(
    `TRUNCATE stub_payout_shares, stub_payouts, credit_events, credits, lots, photo_scans, audit_flags, ward_audit_scores, audit_runs,
              ward_tonnage_logs, wards RESTART IDENTITY CASCADE`
  );
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  hanging = http.createServer(() => {}).listen(0);
});

beforeEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.VISION_CACHE_DIR = 'off';
  setGeminiFetch(undefined);
  resetVisionState();
});

after(async () => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  setGeminiFetch(undefined);
  resetVisionState();
  server?.close();
  hanging?.closeAllConnections();
  hanging?.close();
  await pool.end();
});

const post = async (p, body) => {
  const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
const upload = (extra = {}) => post('/api/scan/photo', { imageBase64: PNG_1PX, mediaType: 'image/png', stream: 'plastic', ...extra });

const answer = (obj) => ({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP' }] });
const ITEMS = {
  not_waste_photo: false,
  items: [
    { label: 'plastic bottle', category: 'plastic', count: 17 },
    { label: 'banana peel', category: 'organic', count: 3 },
  ],
};

// A fake fetch: records each call and answers with the given status and JSON body.
function stubGemini(status, body) {
  const calls = [];
  setGeminiFetch(async (url, init) => {
    calls.push({ url: String(url), init, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
  return calls;
}

test('provider: Gemini when GEMINI_API_KEY is set, Claude otherwise, VISION_PROVIDER overrides', () => {
  assert.equal(visionProvider(), 'gemini');
  process.env.VISION_PROVIDER = 'claude';
  assert.equal(visionProvider(), 'claude');
  delete process.env.VISION_PROVIDER;
  delete process.env.GEMINI_API_KEY;
  assert.equal(visionProvider(), 'claude');
  process.env.VISION_PROVIDER = 'Gemini';
  assert.equal(visionProvider(), 'gemini');
});

test('an upload goes to Gemini generateContent with the key header, the image and a JSON schema', async () => {
  const calls = stubGemini(200, answer(ITEMS));
  const r = await upload();
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.source, 'vision_llm');
  assert.equal(r.body.contaminationPct, 15);
  assert.equal(r.body.model, GEMINI_MODEL);
  assert.equal(r.body.cached, false);
  assert.match(r.body.sourceLabel, /Gemini/);
  assert.match(r.body.sourceLabel, /not a trained or validated waste classifier/);

  assert.equal(calls.length, 1);
  const c = calls[0];
  assert.equal(c.url, `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`);
  assert.equal(c.init.method, 'POST');
  assert.equal(c.init.headers['x-goog-api-key'], 'test-key');
  assert.ok(c.init.signal, 'request carries an abort signal (timeout)');
  const parts = c.body.contents[0].parts;
  assert.deepEqual(parts[0], { inlineData: { mimeType: 'image/png', data: PNG_1PX } });
  assert.match(parts[1].text, /Never name a polymer/);
  assert.match(parts[1].text, /^This photo shows a lot of collected waste/, "Gemini keeps its own prompt; the local prompt (D44) is separate");
  assert.equal(c.body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(c.body.generationConfig.responseSchema.properties.items.items.properties.category.enum,
    ['plastic', 'paper', 'metal', 'glass', 'organic', 'textile', 'other']);

  const { rows } = await pool.query('SELECT model, image_sha256 FROM photo_scans WHERE id = $1', [r.body.scanId]);
  assert.equal(rows[0].model, GEMINI_MODEL);
  assert.match(rows[0].image_sha256, /^[0-9a-f]{64}$/);
});

test('/api/meta says which provider and model an upload would use', async () => {
  const meta = await (await fetch(`${base}/api/meta`)).json();
  assert.equal(meta.photoUpload.provider, 'gemini');
  assert.equal(meta.photoUpload.model, GEMINI_MODEL);
  assert.equal(meta.photoUpload.keySet, true);
});

test('visionKeySet: true only when the chosen provider has its key in the environment', () => {
  const saved = { g: process.env.GEMINI_API_KEY, a: process.env.ANTHROPIC_API_KEY };
  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    assert.equal(visionProvider(), 'claude');
    assert.equal(visionKeySet(), false);
    process.env.ANTHROPIC_API_KEY = 'test-anthropic';
    assert.equal(visionKeySet(), true);
    assert.equal(visionKeySet('gemini'), false);
  } finally {
    if (saved.g === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = saved.g;
    if (saved.a === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = saved.a;
  }
});

test('thought parts are skipped and a polymer label is still hidden (D2)', async () => {
  stubGemini(200, {
    candidates: [{
      content: {
        parts: [
          { text: 'thinking about bottles', thought: true },
          { text: JSON.stringify({ not_waste_photo: false, items: [{ label: 'PET bottle', category: 'plastic', count: 4 }] }) },
        ],
      },
    }],
  });
  const r = await upload();
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.items[0].label, 'plastic item');
  assert.equal(r.body.contaminationPct, 0);
});

test('free-tier rate limit (429): 503 pointing to the samples, then no more calls until the cool-down ends', async () => {
  const calls = stubGemini(429, {
    error: {
      code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota exceeded',
      details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' }],
    },
  });
  const r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /rate limit.*sample/i);
  const again = await upload();
  assert.equal(again.status, 503);
  assert.match(again.body.error, /rate limit.*sample/i);
  assert.equal(calls.length, 1, 'second upload is refused without calling Gemini');
  resetVisionState();
  stubGemini(200, answer(ITEMS));
  assert.equal((await upload()).status, 201);
});

test('a bad or missing key gives a 503 that names GEMINI_API_KEY', async () => {
  stubGemini(400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.', details: [{ reason: 'API_KEY_INVALID' }] } });
  const r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /GEMINI_API_KEY.*sample/);

  stubGemini(403, { error: { code: 403, status: 'PERMISSION_DENIED', message: 'denied' } });
  assert.match((await upload()).body.error, /GEMINI_API_KEY/);

  delete process.env.GEMINI_API_KEY;
  process.env.VISION_PROVIDER = 'gemini';
  const calls = stubGemini(200, answer(ITEMS));
  const none = await upload();
  assert.equal(none.status, 503);
  assert.match(none.body.error, /GEMINI_API_KEY/);
  assert.equal(calls.length, 0);
});

test('server errors, blocked photos and unreadable answers are 503s; a non-waste photo is a 400', async () => {
  stubGemini(503, { error: { code: 503, status: 'UNAVAILABLE', message: 'overloaded' } });
  let r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /\(503\).*sample/);

  stubGemini(200, { promptFeedback: { blockReason: 'SAFETY' } });
  r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /declined/);

  stubGemini(200, { candidates: [{ finishReason: 'SAFETY' }] });
  assert.match((await upload()).body.error, /declined/);

  stubGemini(200, { candidates: [{ content: { parts: [{ text: 'not json {' }] } }] });
  r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /unreadable/);

  stubGemini(200, answer({ not_waste_photo: true, items: [] }));
  assert.equal((await upload()).status, 400);
});

test('no network: a real request to a dead address fails fast with a 503', async () => {
  process.env.GEMINI_BASE_URL = 'http://127.0.0.1:9';
  const t = Date.now();
  const r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /Could not reach the vision model.*sample/);
  assert.ok(Date.now() - t < 3000);
});

test('a network that never answers times out with a 503, not a hang', async () => {
  process.env.GEMINI_BASE_URL = `http://127.0.0.1:${hanging.address().port}`;
  process.env.VISION_TIMEOUT_MS = '500';
  const t = Date.now();
  const r = await upload();
  assert.equal(r.status, 503);
  assert.match(r.body.error, /did not answer within 1 s.*sample/);
  assert.ok(Date.now() - t < 3000);
});

test('saved answers: the same photo is scored again with no model call, for any declared stream', async () => {
  process.env.VISION_CACHE_DIR = await mkdtemp(path.join(tmpdir(), 'chhanni-vision-cache-'));
  const calls = stubGemini(200, answer(ITEMS));
  const first = await upload({ imageBase64: OTHER_IMG, mediaType: 'image/jpeg' });
  assert.equal(first.status, 201);
  assert.equal(first.body.cached, false);
  assert.equal((await readdir(process.env.VISION_CACHE_DIR)).length, 1);

  // Network now dead: the saved answer still works, and the scan is a new stored row.
  setGeminiFetch(async () => { throw new TypeError('fetch failed'); });
  const second = await upload({ imageBase64: OTHER_IMG, mediaType: 'image/jpeg' });
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(second.body.cached, true);
  assert.equal(second.body.contaminationPct, 15);
  assert.notEqual(second.body.scanId, first.body.scanId);
  assert.match(second.body.sourceLabel, /saved answer/);

  const paper = await upload({ imageBase64: OTHER_IMG, mediaType: 'image/jpeg', stream: 'paper' });
  assert.equal(paper.body.cached, true);
  assert.equal(paper.body.contaminationPct, 100);
  assert.equal(calls.length, 1);

  // A non-waste answer is never saved.
  stubGemini(200, answer({ not_waste_photo: true, items: [] }));
  assert.equal((await upload()).status, 400);
  assert.equal((await readdir(process.env.VISION_CACHE_DIR)).length, 1);
});

test('VISION_CACHE_DIR=off: every upload calls the model', async () => {
  const calls = stubGemini(200, answer(ITEMS));
  await upload({ imageBase64: OTHER_IMG, mediaType: 'image/jpeg' });
  const r = await upload({ imageBase64: OTHER_IMG, mediaType: 'image/jpeg' });
  assert.equal(r.body.cached, false);
  assert.equal(calls.length, 2);
});
