// Rehearses the two-beat demo (decisions.md D7) end to end through the same HTTP API the dashboard
// uses, on the DEMO database, asserting every outcome the narration relies on. It resets the demo
// data before each run and after the last one, so it leaves the clean seed-2026 dataset behind.
//   npm run demo:rehearse              one run
//   npm run demo:rehearse -- --runs 3  repeatability check
//   npm run demo:rehearse -- --keep    leave the final run's state in place (for inspection)
//   npm run demo:rehearse -- --check-upload  also send one tiny test image to the vision model (needs
//                                            network + GEMINI_API_KEY or Anthropic credentials; costs one
//                                            request of the free-tier quota, D31)
// Before the runs it checks the stage setup (migrations, audit engine, offline readiness); after
// them it checks for the API on PORT (default 4000) and says whether the dashboard is reachable.
// Everything except --check-upload runs with the network off (D30).
// All data is SYNTHETIC (D5); payouts are simulated stubs (D4, D20).
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { spotCheckRate } from '../src/spotChecks.js';

// Keep in step with frontend/src/App.jsx (DEMO_START, DEMO_WARD) and docs/demo-script.md.
const DEMO_START = '2026-08-02T10:00:00+05:30';
const AFTER_HOLD = '2026-09-01T10:00:00+05:30'; // +30 days, past the 28-day placeholder hold
const TARGET = 'SYN-W27';
const CONTRAST = 'SYN-W01';
// Own-history step (D28, D29): a mid-sized ward with no lots, so the main beats are untouched.
const HISTORY_TARGET = 'SYN-W16';

const args = process.argv.slice(2);
const runsArg = args.indexOf('--runs');
const runs = runsArg >= 0 ? Number(args[runsArg + 1]) : 1;
if (!Number.isInteger(runs) || runs < 1) {
  console.error(`--runs must be a positive integer (got ${args[runsArg + 1]})`);
  process.exit(2);
}
const keep = args.includes('--keep');
const checkUpload = args.includes('--check-upload');
// A 1-pixel PNG: enough to prove the upload path end to end without sending a real photo.
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
// The four illustrated samples (D24): fixed item counts, so fixed estimates and bands.
const SAMPLES = [
  ['bottle-bale', 2.63, 'clean'], ['cardboard', 5, 'clean'], ['household-dry', 15, 'mixed'], ['mixed-bin', 45, 'heavily_contaminated'],
];

const server = createApp().listen(0);
const base = `http://localhost:${server.address().port}`;

// The operator token from .env, if set, goes on every request, as the dashboard sends it (D32).
async function raw(method, route, body, { token = process.env.DEMO_TOKEN } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers['x-demo-token'] = token;
  const res = await fetch(base + route, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function call(method, route, body) {
  const { status, body: json } = await raw(method, route, body);
  if (status >= 400) throw new Error(`${method} ${route} -> ${status}: ${json.error}`);
  return json;
}

async function step(name, fn) {
  const t = Date.now();
  try {
    const note = await fn();
    console.log(`  PASS  ${name}${note ? ` — ${note}` : ''} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  } catch (err) {
    console.log(`  FAIL  ${name}: ${err.message}`);
    throw err;
  }
}

const creditFor = (credits, ward) => credits.find((c) => c.ward_code === ward);

// Scans a lot as the dashboard does by default: if the lot is drawn at random for a spot check
// (D47; about 1 in 5, so it varies run to run), the simulated inspector agrees with the declared
// estimate, so the narration's outcomes don't depend on the draw. drawn counts them for the summary.
let drawn = 0;
async function scanLot(body) {
  const r = await call('POST', '/api/lots', body);
  if (r.lot.spot_check_selected) {
    drawn++;
    const sc = await call('POST', `/api/lots/${r.lot.id}/spot-check`, { contaminationPct: r.lot.contamination_pct, checkedAt: body.scannedAt });
    assert.deepEqual([sc.spotCheck.worse, sc.flag], [false, null]);
  }
  return r;
}

async function rehearse(run) {
  drawn = 0;
  console.log(`\nRun ${run}/${runs}`);
  const s = {};

  await step('reset to clean synthetic dataset', async () => {
    const r = await call('POST', '/api/demo/reset');
    assert.deepEqual([r.wards, r.logs, r.historyLogs], [40, 147206, 883865]);
    assert.match(r.dataNotice, /SYNTHETIC/);
    // After the first full seed every reset should take the fast path (D30).
    if (run > 1) assert.equal(r.mode, 'fast', `expected a fast reset, got full (${r.fallbackReason})`);
    return `${r.mode} reset in ${r.seconds.toFixed(1)} s${r.fallbackReason ? ` (${r.fallbackReason})` : ''}, ${r.wards} wards, ${r.logs} trip entries`;
  });

  await step('photo scan: the four illustrated samples give their fixed estimates and bands (offline)', async () => {
    const got = [];
    for (const [id] of SAMPLES) {
      const r = await call('POST', '/api/scan/sample', { sampleId: id });
      assert.equal(r.source, 'demo_sample');
      const q = await call('POST', '/api/quote', { weightKg: 250, contaminationPct: r.contaminationPct });
      got.push([id, r.contaminationPct, q.classification.band]);
    }
    assert.deepEqual(got, SAMPLES);
    return SAMPLES.map(([id, pct]) => `${id} ${pct}%`).join(', ');
  });

  await step('beat 1: credit value changes live with the contamination band', async () => {
    const q = async (pct) => (await call('POST', '/api/quote', { weightKg: 250, contaminationPct: pct }));
    const got = [];
    for (const pct of [5, 20, 45]) {
      const r = await q(pct);
      assert.equal(r.classification.source, 'mock_rule_based');
      got.push([r.classification.band, r.price.creditValue]);
    }
    assert.deepEqual(got, [['clean', 250], ['mixed', 125], ['heavily_contaminated', 25]]);
    return '250 kg: 5% → 250, 20% → 125, 45% → 25 credits';
  });

  await step('scan two lots into escrow (with simulated payouts)', async () => {
    // Stream and picker ID as the dashboard sends them by default (D39).
    const a = await scanLot({ wardCode: TARGET, weightKg: 250, contaminationPct: 12, scannedAt: DEMO_START, swmStream: 'dry', pickerId: 'SYN-WP-0001' });
    const b = await scanLot({ wardCode: CONTRAST, weightKg: 80, contaminationPct: 4, scannedAt: DEMO_START });
    assert.deepEqual([a.credit.state, a.credit.credit_value, b.credit.state, b.credit.credit_value], ['pending', 125, 'pending', 80]);
    assert.deepEqual([a.payout.status, a.payout.amount_inr, b.payout.amount_inr], ['simulated', 125, 80]);
    s.a = a.credit.id;
    s.b = b.credit.id;
    s.lotA = a.lot.id;
    s.lotB = b.lot.id;
    s.codeA = a.lot.lot_code;
    assert.deepEqual([a.lot.swm_stream, a.lot.picker_id, a.payout.collector_ref], ['dry', 'SYN-WP-0001', 'SYN-WP-0001']);
    // D35: each lot is also a trip row in its ward's log, so the audit checks it.
    assert.ok(a.lot.log_entry_id && b.lot.log_entry_id, 'every lot enters the ward log');
    return `${TARGET} mixed 125, ${CONTRAST} clean 80; ward log entries #${a.lot.log_entry_id}, #${b.lot.log_entry_id}`;
  });

  await step('simulated MRF receipts match the declared weights: no flag', async () => {
    for (const [lotId, kg] of [[s.lotA, 250], [s.lotB, 80]]) {
      const r = await call('POST', `/api/lots/${lotId}/mrf-receipt`, { receivedKg: kg, receivedAt: DEMO_START });
      assert.deepEqual([r.receipt.within_tolerance, r.flag, r.receipt.source], [true, null, 'simulated']);
    }
  });

  await step('clean audit flags no ward', async () => {
    const r = await call('POST', '/api/audit/run', {});
    assert.equal(r.wardsScored, 40);
    assert.deepEqual(r.flaggedWards, []);
    const cycle = await call('POST', '/api/escrow/cycle', { now: DEMO_START });
    assert.deepEqual(cycle, { matured: [], released: [] });
    return `window ${r.periodStart}..${r.periodEnd}`;
  });

  await step(`beat 2: inject rounded phantom entries into ${TARGET}`, async () => {
    const r = await call('POST', '/api/demo/inject', { wardCode: TARGET, kind: 'round', placement: 'spread' });
    assert.equal(r.inserted, 144);
    assert.equal(r.sizing.fraction_source, 'default');
    return `${r.inserted} rows (${(r.sizing.fraction * 100).toFixed(1)}% of ${r.sizing.target_ward_entries})`;
  });

  await step(`re-audit flags only ${TARGET} and its credit is held`, async () => {
    const r = await call('POST', '/api/audit/run', {});
    assert.deepEqual(r.flaggedWards, [TARGET]);
    const { credits } = await call('GET', '/api/credits');
    assert.equal(creditFor(credits, TARGET).held, true);
    assert.equal(creditFor(credits, CONTRAST).held, false);
    const latest = await call('GET', '/api/audit/latest');
    assert.equal(latest.wards[0].ward_code, TARGET);
    s.flags = latest.wards[0].flags.map((f) => f.id);
    assert.equal(s.flags[0], 1, 'the run sheet says "flag #1"');
    assert.equal(creditFor(credits, TARGET).holding_flag_ids[0], 1);
    const q = Math.min(...latest.wards[0].flags.map((f) => f.score));
    assert.ok(q < 1e-10, `expected overwhelming evidence, got q = ${q}`);
    return `flag(s) #${s.flags.join(', #')} (${latest.wards[0].flags.map((f) => f.check_type).join(', ')}), q = ${q.toExponential(1)}`;
  });

  await step('+30 days: clean ward credit becomes tradable, held one stays pending', async () => {
    const r = await call('POST', '/api/escrow/cycle', { now: AFTER_HOLD });
    assert.deepEqual([r.matured, r.released], [[s.b], [s.b]]);
    const { credits } = await call('GET', '/api/credits');
    assert.equal(creditFor(credits, CONTRAST).state, 'tradable');
    assert.equal(creditFor(credits, TARGET).state, 'pending');
    assert.equal(creditFor(credits, TARGET).held, true);
  });

  await step(`another collector's lot in ${TARGET} is held by the same ward flag`, async () => {
    const h = await scanLot({ wardCode: TARGET, weightKg: 100, contaminationPct: 4, scannedAt: DEMO_START, collectorRef: 'SYN-COLLECTOR-02' });
    await call('POST', `/api/lots/${h.lot.id}/mrf-receipt`, { receivedKg: 100, receivedAt: DEMO_START });
    s.h = h.credit.id;
    const { credits } = await call('GET', '/api/credits');
    assert.deepEqual(credits.find((c) => c.id === s.h).holding_flag_ids, s.flags);
  });

  await step('inspector confirms and claws back only the named credit; the other collector is released', async () => {
    await call('POST', `/api/flags/${s.flags[0]}/inspect`);
    const r = await call('POST', `/api/flags/${s.flags[0]}/confirm`, { creditIds: [s.a] });
    assert.deepEqual(r.clawedBack, [s.a]);
    for (const id of s.flags.slice(1)) await call('POST', `/api/flags/${id}/confirm`, { creditIds: [] });
    const { events } = await call('GET', `/api/credits/${s.a}/events`);
    assert.deepEqual(events.map((e) => e.to_state), ['pending', 'clawed_back']);
    assert.equal(events.at(-1).audit_flag_id, s.flags[0]);
    const cycle = await call('POST', '/api/escrow/cycle', { now: AFTER_HOLD });
    assert.deepEqual([cycle.matured, cycle.released], [[s.h], [s.h]]);
    return `credit #${s.a} clawed back; credit #${s.h} (SYN-COLLECTOR-02) became tradable`;
  });

  await step('the clawed-back lot\'s QR label resolves to its record (D39)', async () => {
    const r = await call('GET', `/api/lots/by-code/${s.codeA}`);
    assert.deepEqual([r.lot.credit_id, r.lot.state, r.lot.picker_id, r.lot.swm_stream], [s.a, 'clawed_back', 'SYN-WP-0001', 'dry']);
    assert.match(r.label, /not a custody trail/);
    return `${s.codeA} → credit #${s.a} clawed back, picker SYN-WP-0001`;
  });

  // Buyer view (D49): only tradable lots are offered; reserve and buy are simulated (no price, the
  // credit stays tradable); the evidence summary is refused for a clawed-back lot. Skipped when MARKET_VIEW=off.
  if ((await call('GET', '/api/meta')).market?.enabled) {
    await step('buyer view offers only the tradable lots; a bulk generator reserves and buys one (simulated)', async () => {
      const m = await call('GET', '/api/market');
      assert.deepEqual(m.lots.map((l) => l.credit_id).sort((x, y) => x - y), [s.b, s.h].sort((x, y) => x - y));
      const lot = m.lots.find((l) => l.credit_id === s.b);
      const r = await call('POST', '/api/market/reservations', { creditId: s.b, buyerKind: 'bulk_generator', buyerRef: 'SYN-BUYER-0001' });
      await call('POST', `/api/market/reservations/${r.id}/purchase`);
      const e = await call('GET', `/api/market/evidence/${lot.lot_code}`);
      assert.deepEqual([e.reservation.status, e.credit.state, e.audit.ward_flagged, e.flags.length], ['purchased', 'tradable', false, 0]);
      assert.match(e.labels.notCertificate, /not a certificate/);
      assert.equal((await raw('GET', `/api/market/evidence/${s.codeA}`)).status, 409, 'no evidence summary for a clawed-back lot');
      return `${m.lots.length} lots offered; ${lot.lot_code} bought by SYN-BUYER-0001 (simulated), evidence from audit run #${e.audit.run_id}`;
    });
  }

  await step(`a simulated MRF receipt 20% short holds only that lot; inspector claws it back`, async () => {
    const c = await scanLot({ wardCode: CONTRAST, weightKg: 200, contaminationPct: 4, scannedAt: DEMO_START });
    const r = await call('POST', `/api/lots/${c.lot.id}/mrf-receipt`, { receivedKg: 160, receivedAt: DEMO_START });
    assert.deepEqual([r.receipt.within_tolerance, r.receipt.shortfall_pct, r.flag.check_type], [false, 20, 'mrf_receipt']);
    const cycle = await call('POST', '/api/escrow/cycle', { now: AFTER_HOLD });
    assert.deepEqual([cycle.matured, cycle.released], [[], []]);
    const { credits } = await call('GET', '/api/credits');
    assert.deepEqual(credits.find((x) => x.id === c.credit.id).holding_flag_ids, [r.flag.id]);
    assert.equal(credits.find((x) => x.id === s.b).state, 'tradable', 'the same ward-day lot with a matching receipt is untouched');
    const done = await call('POST', `/api/flags/${r.flag.id}/confirm`, { creditIds: [c.credit.id] });
    assert.deepEqual(done.clawedBack, [c.credit.id]);
    return `flag #${r.flag.id} on lot ${c.lot.lot_code}: declared 200 kg, received 160 kg (simulated)`;
  });

  await step('a spot check that finds a worse band than declared holds only that lot (D47)', async () => {
    // Checked by hand, whether or not the draw picked it: an inspector may check any lot.
    const c = await call('POST', '/api/lots', { wardCode: CONTRAST, weightKg: 150, contaminationPct: 4, scannedAt: DEMO_START });
    await call('POST', `/api/lots/${c.lot.id}/mrf-receipt`, { receivedKg: 150, receivedAt: DEMO_START });
    const r = await call('POST', `/api/lots/${c.lot.id}/spot-check`, { contaminationPct: 40, checkedAt: DEMO_START });
    assert.deepEqual([r.spotCheck.declared_band, r.spotCheck.found_band, r.flag.check_type], ['clean', 'heavily_contaminated', 'spot_check']);
    assert.match(r.label, /Simulated spot check/);
    const cycle = await call('POST', '/api/escrow/cycle', { now: AFTER_HOLD });
    assert.deepEqual(cycle.released, []);
    const { credits } = await call('GET', '/api/credits');
    assert.deepEqual(credits.find((x) => x.id === c.credit.id).holding_flag_ids, [r.flag.id]);
    assert.equal(credits.find((x) => x.id === s.b).state, 'tradable', 'the same ward-day lot is untouched');
    const done = await call('POST', `/api/flags/${r.flag.id}/confirm`, { creditIds: [c.credit.id] });
    assert.deepEqual(done.clawedBack, [c.credit.id]);
    const meta = await call('GET', '/api/meta');
    assert.match(meta.placeholders.lotSpotCheck.rateLabel, /placeholder/);
    return `flag #${r.flag.id}: declared clean, inspector found heavily contaminated (simulated); ${drawn} lot(s) drawn by the 1-in-5 draw this run`;
  });

  await step('the same lot entered twice is refused as a likely duplicate (D46)', async () => {
    const body = { wardCode: CONTRAST, weightKg: 61, contaminationPct: 4, scannedAt: DEMO_START };
    const first = await call('POST', '/api/lots', body);
    const again = await raw('POST', '/api/lots', body);
    assert.equal(again.status, 409);
    assert.equal(again.body.duplicateOf, first.lot.lot_code);
    return `second entry → 409, matches ${first.lot.lot_code}`;
  });

  await step(`own history: phantom trips copied from ${HISTORY_TARGET}'s own loads (+50%) are caught by the history check alone`, async () => {
    const inj = await call('POST', '/api/demo/inject', { wardCode: HISTORY_TARGET, kind: 'pad' });
    assert.equal(inj.sizing.fraction, 0.5);
    const r = await call('POST', '/api/audit/run', {});
    assert.deepEqual(r.flaggedWards, [HISTORY_TARGET, TARGET].sort());
    const latest = await call('GET', '/api/audit/latest');
    const w = latest.wards.find((x) => x.ward_code === HISTORY_TARGET);
    assert.deepEqual(w.flags.map((f) => f.check_type), ['history']);
    const h = w.metrics.history;
    assert.ok(h.windows_used === 6 && h.ratio_to_forecast > 1.4, JSON.stringify(h));
    return `${inj.inserted} phantom trips, reported ${h.ratio_to_forecast.toFixed(2)}x its own forecast, q = ${h.q_value.toExponential(1)}`;
  });
}

// Stage setup, checked once before the runs.
async function preflight() {
  console.log('\nPreflight');
  await step('spot-check rate (SPOT_CHECK_RATE) is valid (D47)', async () => {
    const rate = spotCheckRate();
    return rate === 0 ? 'off' : `${Math.round(rate * 100)}% of lots without a photo drawn (placeholder)`;
  });
  await step('database: every migration applied', async () => {
    const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../db/migrations');
    const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
    const { rows } = await pool.query('SELECT filename FROM schema_migrations ORDER BY filename');
    const missing = files.filter((f) => !rows.some((r) => r.filename === f));
    assert.deepEqual(missing, [], `run npm run db:migrate first; missing ${missing.join(', ')}`);
    return `${files.length} migrations`;
  });
  await step('audit engine: Python engine starts and answers', async () => {
    const r = await call('GET', '/api/engine');
    return `engine ${r.engine_version}`;
  });
  const meta = await call('GET', '/api/meta');
  if (meta.operatorToken.required) {
    await step('operator token: reset without the token is refused', async () => {
      const r = await raw('POST', '/api/demo/reset', undefined, { token: '' });
      assert.equal(r.status, 401);
      return 'DEMO_TOKEN set; the dashboard needs it once per browser';
    });
  } else {
    console.log('  INFO  no DEMO_TOKEN: operator routes are open to this machine only (API on 127.0.0.1, D32).');
  }
  if (!meta.photoUpload.enabled) {
    await step('offline mode: photo upload is refused at once and points to the samples', async () => {
      const t = Date.now();
      const r = await raw('POST', '/api/scan/photo', { imageBase64: PNG_1PX, mediaType: 'image/png', stream: 'plastic' });
      assert.equal(r.status, 503);
      assert.match(r.body.error, /sample/);
      assert.ok(Date.now() - t < 2000);
      return 'PHOTO_UPLOAD=off';
    });
  } else if (checkUpload) {
    const { provider, model } = meta.photoUpload;
    await step(`live upload: one test image reaches the vision model (${provider}, ${model})`, async () => {
      const t = Date.now();
      const r = await raw('POST', '/api/scan/photo', { imageBase64: PNG_1PX, mediaType: 'image/png', stream: 'plastic' });
      // A blank pixel isn't a waste photo, so a working model answers 400 "does not look like a waste lot"
      // (or, rarely, a 201 estimate). 503 means no key, no network, a timeout or a rate limit (D31);
      // the message says which. A non-waste answer is never saved, so this always asks the model.
      assert.notEqual(r.status, 503, r.body.error);
      return `HTTP ${r.status} in ${((Date.now() - t) / 1000).toFixed(1)} s (uses 1 request of the ${provider} quota)`;
    });
  } else {
    console.log(`  INFO  photo upload is ON (${meta.photoUpload.provider}, ${meta.photoUpload.model}, `
      + `timeout ${meta.photoUpload.timeoutSeconds} s); not exercised. `
      + 'Add --check-upload to test it, or set PHOTO_UPLOAD=off in .env for an offline stage.');
  }
}

// Is the stage API (terminal 2) up? Informational: the rehearsal itself runs its own copy.
async function liveCheck() {
  const port = Number(process.env.PORT) || 4000;
  const url = `http://localhost:${port}`;
  try {
    const health = await (await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(2000) })).json();
    const page = await fetch(`${url}/`, { signal: AbortSignal.timeout(2000) });
    const dash = page.ok && /<div id="root">/.test(await page.text());
    console.log(`  INFO  stage API on :${port} is ${health.ok ? 'up' : 'DOWN (db)'}; `
      + (dash ? `dashboard served at ${url}` : 'no built dashboard there: use the Vite dev server on :5173'));
  } catch {
    console.log(`  WARN  no API on :${port}. Start it (cd backend && npm start) before presenting.`);
  }
}

let failed = false;
try {
  await preflight();
  for (let i = 1; i <= runs; i++) await rehearse(i);
  console.log(`\nREHEARSAL PASSED (${runs} run${runs === 1 ? '' : 's'}). All data synthetic; payouts simulated.`);
} catch {
  failed = true;
  console.log('\nREHEARSAL FAILED — fix before presenting.');
} finally {
  if (!keep) {
    await call('POST', '/api/demo/reset').then(() => console.log('Demo data reset to the clean seed.')).catch((e) => {
      console.log(`Final reset failed: ${e.message}`);
      failed = true;
    });
  }
  if (!failed) await liveCheck();
  server.close();
  await pool.end();
  process.exitCode = failed ? 1 : 0;
}
