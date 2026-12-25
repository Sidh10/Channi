// Buyer view (decisions.md D49, migration 018). A buyer sees only lots whose credit is tradable: the
// escrow hold elapsed, a finished audit run scored the ward and nothing holds the lot, and it has a
// simulated MRF receipt (D17, D33). A synthetic buyer can reserve one lot and then mark it bought.
// For each offered lot, an audit evidence summary lists what the demo checked.
//
// SIMULATED: buyer IDs are synthetic, no price is set, no money moves and no payout is written.
// Buying does not change the credit's state (D9 keeps tradable terminal). The evidence summary is
// never a certificate: only the local body generates EBWGR certificates (SWM Rules 2026, Rule 10(1))
// and only registered plastic waste processors issue EPR certificates (PWM Rules Schedule II para 11.5),
// both in docs/data-sources.md.
import { ConflictError, NotFoundError, ValidationError, parseId } from './errors.js';
import { LOCAL_TZ } from './escrow.js';
import { CREDIT_UNIT } from './pricing.js';

// Order matters: the payer story leads with bulk generators (D49).
export const BUYER_KINDS = Object.freeze({
  bulk_generator: 'Bulk waste generator wanting audited evidence of where its dry waste went',
  recycler: 'Recycler or aggregator buying the sorted material',
  producer: 'Producer or brand owner with plastic EPR targets',
});

export const MARKET_LABELS = Object.freeze({
  simulated: 'Buyer view · simulated: no buyer has agreed to take these lots',
  offered: 'Only tradable lots are offered: escrow hold over, audit passed with nothing holding the lot, MRF receipt recorded',
  noPrice: 'No price is set and no money moves: buying here only records who took the lot. Who funds the credit is not decided',
  buyerId: 'synthetic buyer ID (SYN-BUYER- and 4-6 digits); no real company is named',
  notCertificate: 'Audit evidence summary, not a certificate. Chhanni does not issue, price or trade EBWGR certificates '
    + '(only the local body generates those, on the Centralised Online Portal) or EPR certificates (only registered plastic '
    + 'waste processors issue those). It records what this demo checked for one lot; every weight, receipt and audit '
    + 'result in it is synthetic or simulated',
  confidence: 'ward confidence score from the audit run: a ranking score, not a probability',
});

// On unless MARKET_VIEW=off, so it can be switched off on stage without a code change.
export function marketEnabled(env = process.env) {
  return String(env.MARKET_VIEW ?? '').trim().toLowerCase() !== 'off';
}

const BUYER_REF_RE = /^SYN-BUYER-[0-9]{4,6}$/;

function parseBuyer({ buyerKind, buyerRef }) {
  if (typeof buyerKind !== 'string' || !Object.hasOwn(BUYER_KINDS, buyerKind)) {
    throw new ValidationError(`buyerKind must be one of ${Object.keys(BUYER_KINDS).join(', ')}`);
  }
  const ref = typeof buyerRef === 'string' ? buyerRef.trim().toUpperCase() : '';
  if (!BUYER_REF_RE.test(ref)) {
    throw new ValidationError('buyerRef must be a synthetic buyer ID: SYN-BUYER- and 4-6 digits, e.g. SYN-BUYER-0001');
  }
  return { kind: buyerKind, ref };
}

// The audit run that released a credit is named in its tradable state_reason ("cleared by audit run N").
const RELEASE_RUN = `NULLIF(substring(c.state_reason FROM 'audit run ([0-9]+)'), '')::int`;

const RESERVATION_JSON = `CASE WHEN mr.id IS NOT NULL THEN json_build_object(
  'id', mr.id, 'buyer_kind', mr.buyer_kind, 'buyer_ref', mr.buyer_ref, 'status', mr.status, 'source', mr.source,
  'created_at', mr.created_at, 'status_changed_at', mr.status_changed_at) END`;

const OFFER_SQL = `
  SELECT c.id AS credit_id, c.credit_value::float8 AS credit_value, c.state, c.state_changed_at,
         l.id AS lot_id, l.lot_code, w.ward_code, l.swm_stream, l.band, l.band_source,
         l.contamination_pct::float8 AS contamination_pct, l.weight_kg::float8 AS weight_kg, l.scanned_at,
         r.received_kg::float8 AS received_kg, r.shortfall_pct::float8 AS shortfall_pct, r.source AS receipt_source,
         run.id AS audit_run_id, run.period_start::text AS audit_period_start, run.period_end::text AS audit_period_end,
         s.confidence_score::float8 AS confidence_score, s.flagged AS ward_flagged,
         ${RESERVATION_JSON} AS reservation
  FROM credits c
  JOIN lots l ON l.id = c.lot_id
  JOIN wards w ON w.id = l.ward_id
  LEFT JOIN mrf_receipts r ON r.lot_id = l.id
  LEFT JOIN audit_runs run ON run.id = ${RELEASE_RUN}
  LEFT JOIN ward_audit_scores s ON s.audit_run_id = run.id AND s.ward_id = l.ward_id
  LEFT JOIN market_reservations mr ON mr.credit_id = c.id AND mr.status IN ('reserved', 'purchased')
  WHERE c.state = 'tradable'`;

// Offered lots, newest tradable first, and how many credits are not offered yet (counted only).
export async function listMarket(client) {
  const { rows } = await client.query(`${OFFER_SQL} ORDER BY c.state_changed_at DESC, c.id DESC`);
  const counts = await client.query(`SELECT state::text, count(*)::int AS n FROM credits WHERE state <> 'tradable' GROUP BY state`);
  const notOffered = { pending: 0, matured: 0, clawed_back: 0 };
  for (const r of counts.rows) notOffered[r.state] = r.n;
  return { unit: CREDIT_UNIT, lots: rows, notOffered };
}

const RES_COLS = 'id, credit_id, buyer_kind, buyer_ref, status, source, created_at, status_changed_at';

export async function reserveLot(client, { creditId, buyerKind, buyerRef } = {}) {
  const id = parseId(creditId, 'credit id');
  const buyer = parseBuyer({ buyerKind, buyerRef });
  // Lock the credit row so two reservations can't race past the checks below.
  const credit = await client.query('SELECT state FROM credits WHERE id = $1 FOR UPDATE', [id]);
  if (credit.rowCount === 0) throw new NotFoundError(`credit ${id} not found`);
  if (credit.rows[0].state !== 'tradable') {
    throw new ConflictError(`credit ${id} is ${credit.rows[0].state}, not tradable: only audited lots with an MRF receipt can be reserved`);
  }
  const live = await client.query(
    `SELECT id, status FROM market_reservations WHERE credit_id = $1 AND status IN ('reserved', 'purchased')`, [id]);
  if (live.rowCount > 0) throw new ConflictError(`credit ${id} is already ${live.rows[0].status} (reservation ${live.rows[0].id})`);
  const { rows } = await client.query(
    `INSERT INTO market_reservations (credit_id, buyer_kind, buyer_ref) VALUES ($1, $2, $3) RETURNING ${RES_COLS}`,
    [id, buyer.kind, buyer.ref]);
  return rows[0];
}

async function moveReservation(client, reservationId, to) {
  const id = parseId(reservationId, 'reservation id');
  const { rows } = await client.query(
    `UPDATE market_reservations SET status = $2 WHERE id = $1 AND status = 'reserved' RETURNING ${RES_COLS}`, [id, to]);
  if (rows.length > 0) return rows[0];
  const cur = await client.query('SELECT status FROM market_reservations WHERE id = $1', [id]);
  if (cur.rowCount === 0) throw new NotFoundError(`reservation ${id} not found`);
  throw new ConflictError(`reservation ${id} is ${cur.rows[0].status}; only a reserved lot can be ${to}`);
}

// Simulated: records the buyer took the lot. No price, no money, no payout; the credit stays tradable.
export const purchaseReservation = (client, id) => moveReservation(client, id, 'purchased');
export const cancelReservation = (client, id) => moveReservation(client, id, 'cancelled');

// Everything the demo checked for one offered lot. Read-only. Tradable lots only (409 otherwise).
export async function auditEvidence(client, lotCode) {
  const code = typeof lotCode === 'string' ? lotCode.trim().toUpperCase() : '';
  if (!code || code.length > 64) throw new ValidationError('not a lot code');
  const lot = await client.query(
    `SELECT c.id AS credit_id, c.state FROM lots l JOIN credits c ON c.lot_id = l.id WHERE l.lot_code = $1`, [code]);
  if (lot.rowCount === 0) throw new NotFoundError(`no lot ${code} in this demo database`);
  if (lot.rows[0].state !== 'tradable') {
    throw new ConflictError(`lot ${code} is ${lot.rows[0].state}, not tradable: an evidence summary is only given for audited lots with an MRF receipt`);
  }
  const creditId = lot.rows[0].credit_id;
  const offer = (await client.query(`${OFFER_SQL} AND c.id = $1`, [creditId])).rows[0];
  const detail = (await client.query(
    `SELECT c.pricing_version, c.created_at AS credit_created_at, l.picker_id, l.collector_ref, ps.source AS photo_scan_source,
            r.declared_kg::float8 AS declared_kg, r.tolerance_pct::float8 AS tolerance_pct, r.within_tolerance, r.received_at,
            run.engine_version, run.finished_at AS audit_finished_at,
            l.spot_check_selected, sc.found_band AS spot_check_found_band, sc.worse AS spot_check_worse, sc.checked_at AS spot_checked_at
     FROM credits c JOIN lots l ON l.id = c.lot_id
     LEFT JOIN spot_checks sc ON sc.lot_id = l.id
     LEFT JOIN photo_scans ps ON ps.id = l.photo_scan_id
     LEFT JOIN mrf_receipts r ON r.lot_id = l.id
     LEFT JOIN audit_runs run ON run.id = ${RELEASE_RUN}
     WHERE c.id = $1`, [creditId])).rows[0];
  const events = (await client.query(
    `SELECT from_state::text, to_state::text, reason, audit_flag_id, created_at FROM credit_events WHERE credit_id = $1 ORDER BY id`,
    [creditId])).rows;
  // Every flag that ever covered this lot, with how it ended (same coverage rule as escrow.js).
  const flags = (await client.query(
    `SELECT f.id, f.check_type, f.status, f.lot_id IS NOT NULL AS lot_level, f.period_start::text, f.period_end::text, f.created_at
     FROM audit_flags f JOIN lots l ON l.id = (SELECT lot_id FROM credits WHERE id = $1)
     WHERE f.lot_id = l.id OR (f.lot_id IS NULL AND f.ward_id = l.ward_id
       AND (l.scanned_at AT TIME ZONE $2)::date BETWEEN f.period_start AND f.period_end)
     ORDER BY f.id`, [creditId, LOCAL_TZ])).rows;
  return {
    labels: MARKET_LABELS,
    unit: CREDIT_UNIT,
    lot: {
      lot_code: offer.lot_code, ward_code: offer.ward_code, swm_stream: offer.swm_stream, weight_kg: offer.weight_kg,
      band: offer.band, band_source: offer.band_source, contamination_pct: offer.contamination_pct,
      photo_scan_source: detail.photo_scan_source, scanned_at: offer.scanned_at, picker_id: detail.picker_id,
    },
    // Random spot check of the declared band (D47): drawn or not, and what the simulated check found.
    spotCheck: {
      selected: detail.spot_check_selected,
      found_band: detail.spot_check_found_band, worse: detail.spot_check_worse, checked_at: detail.spot_checked_at,
    },
    credit: {
      id: creditId, state: offer.state, credit_value: offer.credit_value, pricing_version: detail.pricing_version,
      created_at: detail.credit_created_at, tradable_since: offer.state_changed_at,
    },
    mrfReceipt: offer.received_kg === null ? null : {
      received_kg: offer.received_kg, declared_kg: detail.declared_kg, shortfall_pct: offer.shortfall_pct,
      tolerance_pct: detail.tolerance_pct, within_tolerance: detail.within_tolerance, source: offer.receipt_source,
      received_at: detail.received_at,
    },
    audit: offer.audit_run_id === null ? null : {
      run_id: offer.audit_run_id, period_start: offer.audit_period_start, period_end: offer.audit_period_end,
      finished_at: detail.audit_finished_at, engine_version: detail.engine_version,
      confidence_score: offer.confidence_score, ward_flagged: offer.ward_flagged,
    },
    flags,
    events,
    reservation: offer.reservation,
  };
}
