// The audit API runs only the default window, the latest 28 days (decisions.md D14, D32): a custom
// 5-day window flagged a clean ward in verification, and the published rates hold for 28 days only.
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { createApp } from '../src/app.js';

let server;
let base;
before(() => {
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server?.close();
  await pool.end();
});

const run = async (body) => {
  const res = await fetch(`${base}/api/audit/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

test('a custom audit window is refused with 400, before the engine runs', async () => {
  for (const body of [
    { periodStart: '2026-07-28', periodEnd: '2026-08-02' },
    { periodStart: '2026-07-06' },
    { periodEnd: '2026-08-01' },
    { periodStart: null, periodEnd: '2026-08-01' },
  ]) {
    const r = await run(body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.match(r.body.error, /latest 28 days/);
  }
});
