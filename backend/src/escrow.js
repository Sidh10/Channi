// Escrow service: issues credits and moves them through the D3 state machine in response to
// time and audit results (decisions.md D3, D9, D17). The database triggers enforce which
// transitions are legal; this module decides *when* each one happens.
//
//   pending  --(hold elapsed, not held)-->               matured
//   matured  --(covered by a finished audit, lot has an MRF receipt (simulated, D33), a lot drawn for a
//               spot check has one (simulated, D47), not held)--> tradable
//   pending|matured --(inspector confirms an audit flag and names this credit, D34)--> clawed_back
//
// "Held" is derived, not a state: a credit is held while an open or under-inspection audit
// flag covers it: a ward flag covers its ward and scan dates, a lot-level flag (a short MRF
// receipt, D33) covers only its lot. Held credits can't mature or become tradable.
// Every state change is a single SQL statement (atomic on its own), so each function is safe to
// call with a pooled client or inside a caller's transaction.

import { priceLot } from './pricing.js';
import { NotFoundError, ConflictError, ValidationError } from './errors.js';

// Placeholder: one full audit window. Maturing needs only the hold to elapse (and no hold
// flag); becoming tradable additionally needs an audit covering the lot and its MRF receipt. A demo design
// parameter, not a regulatory figure.
export const ESCROW_HOLD_DAYS = 28;

// Log dates and scan dates are compared as local calendar dates.
export const LOCAL_TZ = 'Asia/Kolkata';

const HOLDING_FLAG_STATUSES = ['open', 'under_inspection'];

// SQL fragment: true when audit flag f covers lot l. A lot-level flag (an MRF receipt short of the
// declared weight, D33) covers only its own lot. A ward flag covers every lot in its ward whose local
// scan date is inside the flag period, both ends inclusive (periods are NOT NULL, migration 005).
// $tz = LOCAL_TZ.
const flagCoversLot = (tz) => `
  (f.lot_id = l.id OR (f.lot_id IS NULL AND f.ward_id = l.ward_id
   AND (l.scanned_at AT TIME ZONE ${tz})::date BETWEEN f.period_start AND f.period_end))`;

const isHeld = (tz, statuses) => `EXISTS (
  SELECT 1 FROM audit_flags f
  WHERE f.status = ANY(${statuses}) AND ${flagCoversLot(tz)})`;

export async function issueCredit(client, lotId) {
  const lot = await client.query(
    `SELECT id, band, weight_kg, scanned_at FROM lots WHERE id = $1`,
    [lotId]
  );
  if (lot.rowCount === 0) throw new Error(`lot ${lotId} not found`);
  const { band, weight_kg, scanned_at } = lot.rows[0];
  const price = priceLot({ band, weightKg: Number(weight_kg) });
  const { rows } = await client.query(
    `INSERT INTO credits (lot_id, credit_value, pricing_version, state_reason, matures_at)
     VALUES ($1, $2, $3, 'lot scanned and priced', $4::timestamptz + make_interval(days => $5))
     RETURNING *`,
    [lotId, price.creditValue, price.pricingVersion, scanned_at, ESCROW_HOLD_DAYS]
  );
  return rows[0];
}

export async function matureDueCredits(client, now = new Date()) {
  const { rows } = await client.query(
    `UPDATE credits c SET state = 'matured', state_reason = 'escrow hold elapsed'
     FROM lots l
     WHERE l.id = c.lot_id AND c.state = 'pending' AND c.matures_at <= $1
       AND NOT ${isHeld('$2', '$3')}
     RETURNING c.id`,
    [now, LOCAL_TZ, HOLDING_FLAG_STATUSES]
  );
  return rows.map((r) => r.id);
}

// Matured credits whose lot falls inside a finished audit run that scored the lot's ward, whose
// lot has an MRF receipt (simulated, D33; a short receipt opens its own holding flag), whose lot, if
// drawn for a spot check, has one (simulated, D47; a worse band opens its own holding flag), and that no
// open/under-inspection flag holds, become tradable.
export async function releaseAuditedCredits(client) {
  const { rows } = await client.query(
    `UPDATE credits c SET state = 'tradable',
       state_reason = 'cleared by audit run ' || cover.run_id
     FROM lots l,
     LATERAL (
       SELECT max(r.id) AS run_id
       FROM audit_runs r JOIN ward_audit_scores s ON s.audit_run_id = r.id
       WHERE s.ward_id = l.ward_id AND r.finished_at IS NOT NULL
         AND (l.scanned_at AT TIME ZONE $1)::date BETWEEN r.period_start AND r.period_end
     ) cover
     WHERE l.id = c.lot_id AND c.state = 'matured' AND cover.run_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM mrf_receipts r WHERE r.lot_id = l.id)
       AND (NOT l.spot_check_selected OR EXISTS (SELECT 1 FROM spot_checks sc WHERE sc.lot_id = l.id))
       AND NOT ${isHeld('$1', '$2')}
     RETURNING c.id`,
    [LOCAL_TZ, HOLDING_FLAG_STATUSES]
  );
  return rows.map((r) => r.id);
}

export async function runEscrowCycle(client, now = new Date()) {
  const matured = await matureDueCredits(client, now);
  const released = await releaseAuditedCredits(client);
  return { matured, released };
}

async function setFlagStatus(client, flagId, to, allowedFrom) {
  const { rows } = await client.query(
    `UPDATE audit_flags SET status = $2 WHERE id = $1 AND status = ANY($3) RETURNING *`,
    [flagId, to, allowedFrom]
  );
  if (rows.length === 0) {
    const cur = await client.query(`SELECT status FROM audit_flags WHERE id = $1`, [flagId]);
    if (cur.rowCount === 0) throw new NotFoundError(`audit flag ${flagId} not found`);
    throw new ConflictError(`audit flag ${flagId} is ${cur.rows[0].status}; cannot move it to ${to}`);
  }
  return rows[0];
}

export const startInspection = (client, flagId) =>
  setFlagStatus(client, flagId, 'under_inspection', ['open']);

// Inspector finds the data genuine: the flag stops holding credits (others may still hold them).
export const clearFlag = (client, flagId) =>
  setFlagStatus(client, flagId, 'cleared', HOLDING_FLAG_STATUSES);

// Inspector confirms the audit flag and names which of the credits it holds to claw back
// (creditIds, may be empty; D34). Only those are clawed back, each pointing at this flag (D3:
// clawback only on a failed audit). The other credits it held stay pending/matured and are no longer
// held by this flag, so one fraud no longer wipes every honest credit in the ward-period. A named
// credit must be pending or matured and covered by this flag, or nothing changes (400).
// One statement, so no escrow cycle can see the flag confirmed (no longer holding) before the named
// credits are clawed back.
export function parseCreditIds(creditIds) {
  if (!Array.isArray(creditIds)) {
    throw new ValidationError('creditIds must be a list of the held credit ids to claw back (an empty list claws back none)');
  }
  for (const id of creditIds) {
    if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new ValidationError(`invalid credit id ${JSON.stringify(id)} in creditIds`);
  }
  if (new Set(creditIds).size !== creditIds.length) throw new ValidationError('creditIds lists a credit more than once');
  return creditIds;
}

const heldByFlag = (flagParam, tz, statesSql = "('pending', 'matured')") => `
  SELECT c.id FROM credits c JOIN lots l ON l.id = c.lot_id, audit_flags f
  WHERE f.id = ${flagParam} AND c.state IN ${statesSql} AND ${flagCoversLot(tz)}`;

export async function confirmFlag(client, flagId, { creditIds } = {}) {
  const ids = parseCreditIds(creditIds);
  const { rows } = await client.query(
    `WITH f AS (
       UPDATE audit_flags SET status = 'confirmed'
       WHERE id = $1 AND status = ANY($3)
         AND NOT EXISTS (SELECT 1 FROM unnest($4::int[]) AS want(id)
                         WHERE want.id NOT IN (${heldByFlag('$1', '$2')}))
       RETURNING *
     ), cb AS (
       UPDATE credits c SET state = 'clawed_back', clawback_flag_id = f.id,
         state_reason = 'audit flag ' || f.id || ' (' || f.check_type || ') confirmed on inspection'
       FROM lots l, f
       WHERE l.id = c.lot_id AND c.id = ANY($4) AND c.state IN ('pending', 'matured') AND ${flagCoversLot('$2')}
       RETURNING c.id
     )
     SELECT (SELECT row_to_json(f) FROM f) AS flag,
            COALESCE((SELECT array_agg(id ORDER BY id) FROM cb), '{}') AS clawed_back`,
    [flagId, LOCAL_TZ, HOLDING_FLAG_STATUSES, ids]
  );
  if (!rows[0].flag) {
    const cur = await client.query(`SELECT status FROM audit_flags WHERE id = $1`, [flagId]);
    if (cur.rowCount === 0) throw new NotFoundError(`audit flag ${flagId} not found`);
    if (!HOLDING_FLAG_STATUSES.includes(cur.rows[0].status)) {
      throw new ConflictError(`audit flag ${flagId} is ${cur.rows[0].status}; cannot move it to confirmed`);
    }
    const held = new Set((await client.query(heldByFlag('$1', '$2'), [flagId, LOCAL_TZ])).rows.map((r) => r.id));
    const bad = ids.filter((id) => !held.has(id));
    throw new ValidationError(`credit ${bad.join(', ')} is not held by flag ${flagId}: only pending or matured credits `
      + 'that this flag covers can be clawed back; nothing was changed');
  }
  return { flag: rows[0].flag, clawedBack: rows[0].clawed_back };
}

// Read model for the API/dashboard: each credit with its lot, derived hold, holding flags, and
// held_since (earliest holding flag's created_at; holds write no credit_events row, D17).
// lotCode: only that lot's credit (the QR label lookup, D39).
export async function listCredits(client, { lotCode = null } = {}) {
  const { rows } = await client.query(
    `SELECT c.id, c.state, c.state_reason, c.credit_value, c.pricing_version, c.matures_at,
            c.clawback_flag_id, c.created_at, c.state_changed_at,
            l.id AS lot_id, l.lot_code, l.ward_id, w.ward_code, l.weight_kg, l.band, l.band_source,
            l.contamination_pct, l.scanned_at, l.photo_scan_id, ps.source AS photo_scan_source, l.log_entry_id,
            l.swm_stream, l.picker_id, l.collector_ref,
            COALESCE(h.flag_ids, '{}') AS holding_flag_ids, COALESCE(h.flags, '[]') AS holding_flags,
            CASE WHEN r.id IS NOT NULL THEN json_build_object(
              'id', r.id, 'received_kg', r.received_kg::float8, 'declared_kg', r.declared_kg::float8,
              'shortfall_pct', r.shortfall_pct::float8, 'tolerance_pct', r.tolerance_pct::float8,
              'within_tolerance', r.within_tolerance, 'flag_id', r.flag_id, 'source', r.source,
              'received_at', r.received_at) END AS mrf_receipt,
            l.spot_check_selected, l.spot_check_rate::float8 AS spot_check_rate,
            CASE WHEN sc.id IS NOT NULL THEN json_build_object(
              'id', sc.id, 'declared_band', sc.declared_band, 'found_band', sc.found_band,
              'contamination_pct', sc.contamination_pct::float8, 'worse', sc.worse, 'flag_id', sc.flag_id,
              'source', sc.source, 'checked_at', sc.checked_at) END AS spot_check,
            (c.state IN ('pending', 'matured') AND h.flag_ids IS NOT NULL) AS held,
            CASE WHEN c.state IN ('pending', 'matured') THEN h.held_since END AS held_since
     FROM credits c
     JOIN lots l ON l.id = c.lot_id
     JOIN wards w ON w.id = l.ward_id
     LEFT JOIN photo_scans ps ON ps.id = l.photo_scan_id
     LEFT JOIN mrf_receipts r ON r.lot_id = l.id
     LEFT JOIN spot_checks sc ON sc.lot_id = l.id
     LEFT JOIN LATERAL (
       SELECT array_agg(f.id ORDER BY f.id) AS flag_ids, min(f.created_at) AS held_since,
              json_agg(json_build_object('id', f.id, 'check_type', f.check_type, 'status', f.status,
                                         'lot_level', f.lot_id IS NOT NULL) ORDER BY f.id) AS flags
       FROM audit_flags f
       WHERE f.status = ANY($2) AND ${flagCoversLot('$1')}
     ) h ON true
     WHERE $3::text IS NULL OR l.lot_code = $3
     ORDER BY c.id`,
    [LOCAL_TZ, HOLDING_FLAG_STATUSES, lotCode]
  );
  return rows;
}
