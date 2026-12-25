import path from 'node:path';
import express from 'express';
import { pool } from './db.js';
import { quoteLot, submitLot, getLotByCode, DUPLICATE_WINDOW_MIN, SWM_STREAMS, SWM_STREAM_LABEL, PICKER_ID_LABEL, LOT_LABEL_NOTE } from './lots.js';
import { listCredits, runEscrowCycle, startInspection, confirmFlag, clearFlag } from './escrow.js';
import { runAudit, latestAudit } from './auditRun.js';
import { AUDIT_WINDOW_DAYS, auditWindow, injectTamper } from './syntheticData.js';
import { resetDemo } from './demoReset.js';
import { callEngine, EngineError } from './auditEngine.js';
import { SOURCE_LABEL, THRESHOLDS } from './banding.js';
import { QUALITY_FACTORS, CREDIT_UNIT, PRICING_VERSION } from './pricing.js';
import { ESCROW_HOLD_DAYS } from './escrow.js';
import { operatorGuard } from './operatorToken.js';
import {
  recordSpotCheck, spotCheckRate, SPOT_CHECK_RATE_LABEL, SPOT_CHECK_RECORD_LABEL, SPOT_CHECK_DRAW_LABEL,
} from './spotChecks.js';
import { recordMrfReceipt, MRF_TOLERANCE_PCT, MRF_TOLERANCE_LABEL, MRF_RECEIPT_LABEL } from './mrfReceipts.js';
import { withTransaction } from './db.js';
import {
  CLEANUP_FACILITY_KINDS, CLEANUP_LABELS, CLEANUP_SITE_FACTOR, CLEANUP_TOLERANCE_PCT, CLEANUP_UNIT, CLEANUP_WASTE_KINDS,
  cleanupEnabled, listCleanup, recordCleanupLot, recordCleanupReceipt, resolveCleanupHold,
} from './cleanupCredits.js';
import {
  BUYER_KINDS, MARKET_LABELS, auditEvidence, cancelReservation, listMarket, marketEnabled, purchaseReservation, reserveLot,
} from './market.js';
import { NotFoundError, ValidationError, parseId, parseTimestamp, rejectNul } from './errors.js';
import { STUB_RATE_INR_PER_CREDIT, STUB_LABEL, PREMIUM_SHARES, SPLIT_LABEL } from './payouts.js';
import {
  DEMO_SAMPLES, METHOD_LABEL, SOURCE_LABELS, SPOT_CHECK_LABEL, STREAMS, VisionUnavailableError, photoUploadEnabled, scanPhoto, scanSample,
  visionKeySet, visionModel, visionProvider, visionTimeoutMs,
} from './photoScan.js';

// Shown with any synthetic data the API returns (decisions.md D5).
export const DATA_NOTICE =
  'SYNTHETIC DATA: all wards, logs and lots are synthetic (docs/decisions.md D5). No live MCD data.';

// Every placeholder parameter the UI may display, with how it must be labelled (D15, D16, D17).
export const PLACEHOLDERS = {
  bandingSource: SOURCE_LABEL,
  bandCutoffsPct: { ...THRESHOLDS, label: 'placeholder cut-offs, not a standard' },
  qualityFactors: { ...QUALITY_FACTORS, label: 'placeholder factors, not market prices' },
  creditUnit: { value: CREDIT_UNIT, label: 'placeholder unit (quality-weighted kg), not a traded or regulatory unit' },
  pricingVersion: PRICING_VERSION,
  escrowHoldDays: { value: ESCROW_HOLD_DAYS, label: 'placeholder hold, not a regulatory figure' },
  photoScan: { method: METHOD_LABEL, spotCheck: SPOT_CHECK_LABEL, sources: SOURCE_LABELS, streams: STREAMS },
  stubPayoutRate: { value: STUB_RATE_INR_PER_CREDIT, unit: 'INR per credit', label: `${STUB_LABEL}; not a market price or subsidy rate` },
  payoutSplit: { premiumSharesPct: PREMIUM_SHARES, label: SPLIT_LABEL },
  swmStreams: { values: SWM_STREAMS, default: 'dry', label: SWM_STREAM_LABEL },
  pickerId: { label: PICKER_ID_LABEL },
  lotLabel: { label: LOT_LABEL_NOTE },
  mrfReceipt: { tolerancePct: MRF_TOLERANCE_PCT, toleranceLabel: MRF_TOLERANCE_LABEL, label: MRF_RECEIPT_LABEL },
  // rate is read when /api/meta is called, so it follows SPOT_CHECK_RATE (D47).
  get lotSpotCheck() {
    return { rate: spotCheckRate(), rateLabel: SPOT_CHECK_RATE_LABEL, label: SPOT_CHECK_RECORD_LABEL, drawLabel: SPOT_CHECK_DRAW_LABEL };
  },
  duplicateWindowMin: DUPLICATE_WINDOW_MIN,
};

function cleanupMeta(enabled) {
  if (!enabled) return { enabled: false };
  return {
    enabled: true, unit: CLEANUP_UNIT, labels: CLEANUP_LABELS, wasteKinds: CLEANUP_WASTE_KINDS, facilityKinds: CLEANUP_FACILITY_KINDS,
    siteFactor: { value: CLEANUP_SITE_FACTOR, label: CLEANUP_LABELS.siteFactor },
    tolerancePct: { value: CLEANUP_TOLERANCE_PCT, label: CLEANUP_LABELS.tolerance },
  };
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

const flagId = (req) => parseId(req.params.id, 'flag id');

// staticDir: a built dashboard (frontend/dist) to serve on the same port, so the stage machine
// needs no Vite dev server (D30). API routes still take precedence.
// demoToken: the operator token (DEMO_TOKEN) for routes that change audit or escrow state (D32).
// cleanupCredits: the cleanup-credit track (D40); CLEANUP_CREDITS=off hides its routes and panel.
// marketView: the buyer view (D49); MARKET_VIEW=off hides its routes and panel.
export function createApp({
  db = pool, staticDir = null, demoToken = process.env.DEMO_TOKEN, cleanupCredits = cleanupEnabled(), marketView = marketEnabled(),
} = {}) {
  const operator = operatorGuard(demoToken);
  const app = express();
  // Photo uploads carry a base64 image (up to 5 MB raw), so only that route gets a larger body limit.
  app.use('/api/scan/photo', express.json({ limit: '8mb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use((req, _res, next) => {
    rejectNul(req.body, 'request body');
    rejectNul(req.query, 'query string');
    next();
  });

  app.get('/api/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ ok: true, db: 'up' });
    } catch (err) {
      res.status(503).json({ ok: false, db: 'down', error: err.message });
    }
  });

  app.get('/api/engine', wrap(async (_req, res) => res.json(await callEngine('version'))));

  // logWindow = the audit window (latest 28 days); logRange also covers the seeded past windows.
  app.get('/api/meta', wrap(async (_req, res) => {
    const win = await auditWindow(db);
    res.json({
      dataNotice: DATA_NOTICE, placeholders: PLACEHOLDERS,
      operatorToken: { required: Boolean(demoToken) },
      logWindow: { start: win.start, end: win.end },
      logRange: { start: win.logStart, end: win.end },
      // Offline stage mode (D30): the dashboard greys out upload and points to the samples.
      photoUpload: {
        enabled: photoUploadEnabled(), timeoutSeconds: Math.round(visionTimeoutMs() / 1000),
        provider: visionProvider(), model: visionModel(),
        // Whether the chosen provider's API key is in the environment, so the hint names the right
        // model (D31). Claude can also work through `ant auth login`, which this cannot see.
        keySet: visionKeySet(),
      },
      cleanupCredits: cleanupMeta(cleanupCredits),
      market: marketView ? { enabled: true, buyerKinds: BUYER_KINDS, labels: MARKET_LABELS } : { enabled: false },
    });
  }));

  // Beat 1: live credit value for a simulated scan — no database write.
  app.post('/api/quote', (req, res) => {
    const { weightKg, contaminationPct } = req.body ?? {};
    res.json(quoteLot({ weightKg, contaminationPct }));
  });

  // Photo scan (D24): returns a stored contamination estimate; the lot is created by POST /api/lots.
  app.get('/api/scan/samples', (_req, res) => {
    res.json({ samples: DEMO_SAMPLES.map(({ id, title, stream, image }) => ({ id, title, stream, image })) });
  });

  app.post('/api/scan/sample', wrap(async (req, res) => {
    res.status(201).json(await scanSample(db, { sampleId: req.body?.sampleId }));
  }));

  app.post('/api/scan/photo', wrap(async (req, res) => {
    const { imageBase64, mediaType, stream } = req.body ?? {};
    res.status(201).json(await scanPhoto(db, { imageBase64, mediaType, stream }));
  }));

  app.get('/api/wards', wrap(async (_req, res) => {
    const { rows } = await db.query(
      `SELECT ward_code, name, zone, data_origin FROM wards ORDER BY ward_code`
    );
    res.json({ dataNotice: DATA_NOTICE, wards: rows });
  }));

  app.post('/api/lots', wrap(async (req, res) => {
    const { wardCode, weightKg, contaminationPct, scannedAt, collectorRef, photoScanId, swmStream, pickerId, confirmDuplicate } = req.body ?? {};
    res.status(201).json(await submitLot(db, {
      wardCode, weightKg, contaminationPct, scannedAt, collectorRef, photoScanId, swmStream, pickerId, confirmDuplicate,
    }));
  }));

  // What a lot's QR label resolves to (D39): the lot, its credit, escrow and receipt state. Read-only.
  app.get('/api/lots/by-code/:code', wrap(async (req, res) => {
    res.json({ dataNotice: DATA_NOTICE, label: LOT_LABEL_NOTE, lot: await getLotByCode(db, req.params.code) });
  }));

  // Simulated MRF receipt for a lot (D33): the operator types the received weight. A receipt short of
  // the declared weight by more than the placeholder tolerance opens a lot-level flag that holds the
  // credit. Operator-only because it changes what escrow may release (D32).
  app.post('/api/lots/:id/mrf-receipt', operator, wrap(async (req, res) => {
    const lotId = parseId(req.params.id, 'lot id');
    const { receivedKg, receivedAt } = req.body ?? {};
    const r = await withTransaction((client) => recordMrfReceipt(client, { lotId, receivedKg, receivedAt }), db);
    res.status(201).json({ ...r, label: MRF_RECEIPT_LABEL });
  }));

  // Simulated spot check of a lot's declared band (D47): the operator types the inspector's estimate.
  // A worse band opens a lot-level flag holding that credit; a drawn lot needs one to become tradable.
  app.post('/api/lots/:id/spot-check', operator, wrap(async (req, res) => {
    const lotId = parseId(req.params.id, 'lot id');
    const { contaminationPct, checkedAt } = req.body ?? {};
    const r = await withTransaction((client) => recordSpotCheck(client, { lotId, contaminationPct, checkedAt }), db);
    res.status(201).json({ ...r, label: SPOT_CHECK_RECORD_LABEL });
  }));

  // Cleanup credits for low-value waste (D40): own ledger in kg received at an end-of-life facility.
  // Collection is open like POST /api/lots; the simulated receipt and the hold decision are operator-only.
  if (cleanupCredits) {
    app.get('/api/cleanup', wrap(async (_req, res) => {
      res.json({ dataNotice: DATA_NOTICE, labels: CLEANUP_LABELS, ...(await listCleanup(db)) });
    }));
    app.post('/api/cleanup/lots', wrap(async (req, res) => {
      const { wardCode, wasteKind, collectedKg, collectedAt, collectorRef } = req.body ?? {};
      res.status(201).json(await withTransaction((c) =>
        recordCleanupLot(c, { wardCode, wasteKind, collectedKg, collectedAt, collectorRef }), db));
    }));
    app.post('/api/cleanup/lots/:id/receipt', operator, wrap(async (req, res) => {
      const cleanupLotId = parseId(req.params.id, 'cleanup lot id');
      const { receivedKg, facilityKind, receivedAt } = req.body ?? {};
      const r = await withTransaction((c) => recordCleanupReceipt(c, { cleanupLotId, receivedKg, facilityKind, receivedAt }), db);
      res.status(201).json({ ...r, label: CLEANUP_LABELS.receipt });
    }));
    app.post('/api/cleanup/lots/:id/resolve', operator, wrap(async (req, res) => {
      const cleanupLotId = parseId(req.params.id, 'cleanup lot id');
      const credit = await withTransaction((c) => resolveCleanupHold(c, { cleanupLotId, outcome: req.body?.outcome }), db);
      res.json({ credit });
    }));
  }

  // Buyer view (D49): only tradable lots are offered. Reserve, buy and cancel are SIMULATED (no price,
  // no money, the credit stays tradable) and change no audit or escrow state, so they are open routes
  // like POST /api/lots (D32). The evidence summary is read-only and never a certificate.
  if (marketView) {
    app.get('/api/market', wrap(async (_req, res) => {
      res.json({ dataNotice: DATA_NOTICE, labels: MARKET_LABELS, buyerKinds: BUYER_KINDS, ...(await listMarket(db)) });
    }));
    app.get('/api/market/evidence/:code', wrap(async (req, res) => {
      res.json({ dataNotice: DATA_NOTICE, ...(await auditEvidence(db, req.params.code)) });
    }));
    app.post('/api/market/reservations', wrap(async (req, res) => {
      const { creditId, buyerKind, buyerRef } = req.body ?? {};
      res.status(201).json(await withTransaction((c) => reserveLot(c, { creditId, buyerKind, buyerRef }), db));
    }));
    app.post('/api/market/reservations/:id/purchase', wrap(async (req, res) => res.json(await purchaseReservation(db, req.params.id))));
    app.post('/api/market/reservations/:id/cancel', wrap(async (req, res) => res.json(await cancelReservation(db, req.params.id))));
  }

  app.get('/api/credits', wrap(async (_req, res) => {
    res.json({ dataNotice: DATA_NOTICE, credits: await listCredits(db) });
  }));

  app.get('/api/credits/:id/events', wrap(async (req, res) => {
    const id = parseId(req.params.id, 'credit id');
    const credit = await db.query('SELECT 1 FROM credits WHERE id = $1', [id]);
    if (credit.rowCount === 0) throw new NotFoundError(`credit ${id} not found`);
    const { rows } = await db.query(
      `SELECT id, from_state, to_state, reason, audit_flag_id, created_at
       FROM credit_events WHERE credit_id = $1 ORDER BY id`,
      [id]
    );
    res.json({ events: rows });
  }));

  // Escrow transitions driven by time; `now` lets the demo use a simulated clock (Phase 6).
  app.post('/api/escrow/cycle', operator, wrap(async (req, res) => {
    const now = req.body?.now === undefined ? new Date() : parseTimestamp(req.body.now, 'now');
    res.json(await runEscrowCycle(db, now));
  }));

  // The window is fixed: the latest AUDIT_WINDOW_DAYS days (D14, D32). Detection rates were measured
  // for that window only, and a custom 5-day window flagged a clean ward in verification, so the API
  // takes no period. runAudit() itself still accepts one, for tests and offline analysis.
  app.post('/api/audit/run', operator, wrap(async (req, res) => {
    const { periodStart, periodEnd } = req.body ?? {};
    if ((periodStart ?? null) !== null || (periodEnd ?? null) !== null) {
      throw new ValidationError(`the audit window is fixed at the latest ${AUDIT_WINDOW_DAYS} days (decisions.md D14); send no periodStart or periodEnd`);
    }
    res.status(201).json(await runAudit(db));
  }));

  app.get('/api/audit/latest', wrap(async (_req, res) => {
    const latest = await latestAudit(db);
    // 204 rather than 404: "no audit yet" is a normal state, and a 404 shows as a console error (T22, D38).
    if (!latest) return res.status(204).end();
    res.json({ dataNotice: DATA_NOTICE, ...latest });
  }));

  app.post('/api/flags/:id/inspect', operator, wrap(async (req, res) => res.json(await startInspection(db, flagId(req)))));
  // Body { creditIds: [...] }: the held credits to claw back; the rest are released from this flag (D34).
  app.post('/api/flags/:id/confirm', operator, wrap(async (req, res) =>
    res.json(await confirmFlag(db, flagId(req), { creditIds: req.body?.creditIds }))));
  app.post('/api/flags/:id/clear', operator, wrap(async (req, res) => res.json(await clearFlag(db, flagId(req)))));

  // Beat 2: append engine-generated rounded/fabricated entries to one ward's log.
  app.post('/api/demo/inject', operator, wrap(async (req, res) => {
    const { wardCode, kind, placement, fraction, seed } = req.body ?? {};
    res.status(201).json(await injectTamper(db, { wardCode, kind, placement, fraction, seed }));
  }));

  // Restart the demo from the clean seed-2026 synthetic dataset (D9 allows this). Fast path clears
  // demo activity and checks the seed's fingerprint; anything off falls back to a full reseed (D30).
  app.post('/api/demo/reset', operator, wrap(async (req, res) => {
    const r = await resetDemo(db, { full: req.query.full === '1' });
    res.json(r);
  }));

  app.use('/api', (req, res) => res.status(404).json({ error: `no route ${req.method} ${req.originalUrl}` }));

  if (staticDir) {
    app.use(express.static(staticDir));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(staticDir, 'index.html')));
  }

  // Map errors by type, never by message text. Typed errors (errors.js) and body-parser errors carry
  // a 4xx status; engine input errors are the caller's fault (400), other engine failures are 502;
  // anything else is a server bug (500).
  app.use((err, _req, res, _next) => {
    const status = err.status ?? err.statusCode;
    if (Number.isInteger(status) && status >= 400 && status < 500) {
      return res.status(status).json({ ...(err.body ?? {}), error: err.message });
    }
    // An optional outside service (the photo-scan vision model) is unavailable; the demo can go on.
    if (err instanceof VisionUnavailableError) return res.status(503).json({ error: err.message });
    if (err instanceof EngineError) {
      return res.status(err.errorType === 'invalid_input' ? 400 : 502).json({ error: err.message });
    }
    console.error(err);
    res.status(500).json({ error: 'internal server error', detail: err.message });
  });

  return app;
}
