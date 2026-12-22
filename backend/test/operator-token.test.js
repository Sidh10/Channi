// Operator token on the routes that change audit or escrow state (decisions.md D32).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

const TOKEN = 'test-operator-token-0123';
let guarded;
let open;

const listen = (app) => new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const url = (server, route) => `http://127.0.0.1:${server.address().port}${route}`;
async function post(server, route, headers = {}, body = {}) {
  const res = await fetch(url(server, route), {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

before(async () => {
  guarded = await listen(createApp({ demoToken: TOKEN }));
  open = await listen(createApp({ demoToken: '' }));
});
after(async () => {
  guarded.close();
  open.close();
  await pool.end();
});

const OPERATOR_ROUTES = [
  '/api/demo/reset', '/api/demo/inject', '/api/flags/1/inspect', '/api/flags/1/confirm', '/api/flags/1/clear',
  '/api/escrow/cycle', '/api/audit/run', '/api/lots/1/mrf-receipt', '/api/cleanup/lots/1/receipt', '/api/cleanup/lots/1/resolve',
];

test('operator routes refuse a missing or wrong token with 401, before touching data', async () => {
  for (const route of OPERATOR_ROUTES) {
    const none = await post(guarded, route);
    assert.equal(none.status, 401, `${route} without token`);
    assert.match(none.body.error, /operator token/i);
    const wrong = await post(guarded, route, { 'x-demo-token': `${TOKEN}x` });
    assert.equal(wrong.status, 401, `${route} with wrong token`);
  }
});

test('the right token is accepted', async () => {
  const r = await post(guarded, '/api/escrow/cycle', { 'x-demo-token': TOKEN }, { now: '2026-07-20T10:00:00+05:30' });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.matured));
});

test('read and collector routes stay open', async () => {
  const meta = await fetch(url(guarded, '/api/meta'));
  assert.equal(meta.status, 200);
  const quote = await post(guarded, '/api/quote', {}, { weightKg: 100, contaminationPct: 5 });
  assert.equal(quote.status, 200);
});

test('/api/meta says whether the token is required', async () => {
  assert.deepEqual((await (await fetch(url(guarded, '/api/meta'))).json()).operatorToken, { required: true });
  assert.deepEqual((await (await fetch(url(open, '/api/meta'))).json()).operatorToken, { required: false });
});

test('with no token configured the routes are open (API bound to loopback, D32)', async () => {
  const r = await post(open, '/api/escrow/cycle', {}, { now: '2026-07-20T10:00:00+05:30' });
  assert.equal(r.status, 200);
});

test('a token shorter than 16 characters is refused at start-up', () => {
  assert.throws(() => createApp({ demoToken: 'short' }), /DEMO_TOKEN/);
});
