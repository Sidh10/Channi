// Cleanup credits for low-value waste (decisions.md D40, migration 014; the rules are D27's).
// A second ledger beside material credits, for waste with little or no recycling value. Its unit is
// kg RECEIVED at an end-of-life facility, so it is never added to clean-equivalent kg. A credit has
// no kg until a facility receipt exists, and then it counts the receipt's weight, not the collector's,
// capped at the collected weight: a receipt above what was collected can't earn more (D40, migration 015).
// The new check is a collected-vs-received reconciliation: a receipt short by more than the placeholder
// tolerance holds the credit for inspection (waste may have been dumped on the way).
//
// SYNTHETIC / SIMULATED: collection weights and receipts are typed in for the demo. There is no
// weighbridge, facility system or custody trail (SPEC "Out of scope"), no payout rate and no market.
// Cleanup lots never enter ward_tonnage_logs, so the Benford, roundness, baseline and history checks
// don't see them yet (D40), and no detection rate from D14 or D28 applies to them.
import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError, ValidationError, parseId, parseTimestamp } from './errors.js';
import { MRF_TOLERANCE_PCT } from './mrfReceipts.js';
import { DEFAULT_COLLECTOR } from './payouts.js';

export const CLEANUP_UNIT = 'kg received at an end-of-life facility';
// Placeholder: no sensitive-site or impact multiplier with a number on it (D27).
export const CLEANUP_SITE_FACTOR = 1.0;
// Same placeholder tolerance as the MRF receipt (D33): a demo design parameter, not a standard.
export const CLEANUP_TOLERANCE_PCT = MRF_TOLERANCE_PCT;

export const CLEANUP_WASTE_KINDS = Object.freeze({
  multilayer_packaging: 'Multilayer packaging (chips, biscuit, sachet wrappers)',
  other_low_value_plastic: 'Other low-value plastic (films, carry bags)',
  mixed_litter: 'Mixed litter from a cleanup drive',
});

export const CLEANUP_FACILITY_KINDS = Object.freeze({
  co_processing: 'Cement-kiln co-processing (energy recovery)',
  waste_to_energy: 'Waste-to-energy plant',
  registered_recycler: 'Registered recycler that takes this waste',
});

export const CLEANUP_LABELS = Object.freeze({
  separateLedger: `Separate ledger in ${CLEANUP_UNIT}; never added to material credits (clean-equivalent kg)`,
  notEpr: 'Not an EPR certificate: only registered processors issue those',
  receipt: 'Simulated facility receipt: weight typed in for the demo, not from a weighbridge',
  endOfLife: 'Responsible end-of-life, mostly energy recovery, not recycling',
  siteFactor: 'placeholder site factor 1.0; no impact multiplier',
  tolerance: 'placeholder tolerance, not a weighbridge or regulatory standard',
  noPayout: 'No payout rate is set for cleanup credits',
  notAudited: 'Cleanup lots are not in the ward tonnage log, so the statistical checks do not cover them yet',
});

// On unless CLEANUP_CREDITS=off, so it can be switched off on stage without a code change.
export function cleanupEnabled(env = process.env) {
  return String(env.CLEANUP_CREDITS ?? '').trim().toLowerCase() !== 'off';
}

const MAX_KG = 99999999.99; // NUMERIC(10,2)

function parseKg(value, what) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > MAX_KG) {
    throw new ValidationError(`${what} must be a positive number of kg (got ${value})`);
  }
  const kg = Math.round(n * 100) / 100;
  if (kg <= 0) throw new ValidationError(`${what} rounds to 0 kg (got ${value})`);
  return kg;
}

function parseKind(value, kinds, what) {
  if (typeof value !== 'string' || !Object.hasOwn(kinds, value)) {
    throw new ValidationError(`${what} must be one of ${Object.keys(kinds).join(', ')} (got ${value})`);
  }
  return value;
}

// Runs on the caller's client (wrap it in a transaction).
export async function recordCleanupLot(client, { wardCode, wasteKind, collectedKg, collectedAt, collectorRef = DEFAULT_COLLECTOR }) {
  const kind = parseKind(wasteKind, CLEANUP_WASTE_KINDS, 'wasteKind');
  const kg = parseKg(collectedKg, 'collectedKg');
  const at = collectedAt === undefined ? new Date() : parseTimestamp(collectedAt, 'collectedAt');
  const ward = await client.query('SELECT id FROM wards WHERE ward_code = $1', [wardCode]);
  if (ward.rowCount === 0) throw new ValidationError(`unknown ward ${wardCode}`);
  const code = `CL-${wardCode}-${randomUUID().slice(0, 8).toUpperCase()}`;
  const lot = await client.query(
    `INSERT INTO cleanup_lots (lot_code, ward_id, waste_kind, collected_kg, collector_ref, collected_at)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [code, ward.rows[0].id, kind, kg, collectorRef, at]
  );
  const credit = await client.query(
    `INSERT INTO cleanup_credits (cleanup_lot_id) VALUES ($1) RETURNING *`, [lot.rows[0].id]);
  return { lot: lot.rows[0], credit: credit.rows[0] };
}

export async function recordCleanupReceipt(client, { cleanupLotId, receivedKg, facilityKind, receivedAt }) {
  const id = parseId(cleanupLotId, 'cleanup lot id');
  const kg = parseKg(receivedKg, 'receivedKg');
  const facility = parseKind(facilityKind, CLEANUP_FACILITY_KINDS, 'facilityKind');
  const at = receivedAt === undefined ? new Date() : parseTimestamp(receivedAt, 'receivedAt');

  const found = await client.query(
    `SELECT l.id, l.collected_kg, l.collected_at,
            EXISTS (SELECT 1 FROM cleanup_receipts r WHERE r.cleanup_lot_id = l.id) AS has_receipt
     FROM cleanup_lots l WHERE l.id = $1 FOR UPDATE OF l`, [id]);
  if (found.rowCount === 0) throw new NotFoundError(`cleanup lot ${id} not found`);
  const l = found.rows[0];
  if (l.has_receipt) throw new ConflictError(`cleanup lot ${id} already has a facility receipt; receipts are immutable`);
  if (at < l.collected_at) throw new ValidationError(`receivedAt ${at.toISOString()} is before the lot was collected`);

  const collected = Number(l.collected_kg);
  // Rounded to 2 dp and stored as compared, as in the MRF receipt (D33): exactly 5% passes.
  const shortfallPct = Math.round(((collected - kg) / collected) * 10000) / 100;
  const within = shortfallPct <= CLEANUP_TOLERANCE_PCT;

  const r = await client.query(
    `INSERT INTO cleanup_receipts (cleanup_lot_id, facility_kind, received_kg, collected_kg, shortfall_pct, tolerance_pct, within_tolerance, received_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [id, facility, kg, collected, shortfallPct, CLEANUP_TOLERANCE_PCT, within, at]
  ).catch((err) => {
    if (err.code === '23505' && err.constraint === 'cleanup_receipts_cleanup_lot_id_key') {
      throw new ConflictError(`cleanup lot ${id} already has a facility receipt; receipts are immutable`);
    }
    throw err;
  });
  const credit = await client.query(
    `UPDATE cleanup_credits
     SET state = CASE WHEN $2 THEN 'verified' ELSE 'held' END,
         credit_kg = CASE WHEN $2 THEN round(least($3::numeric, $4::numeric) * site_factor, 2) ELSE NULL END
     WHERE cleanup_lot_id = $1 RETURNING *`,
    [id, within, kg, collected]
  );
  return { receipt: r.rows[0], credit: credit.rows[0] };
}

// A held credit after inspection: 'verify' counts the receipt weight (capped at the collected weight;
// a held receipt is short, so the cap never bites here), 'reject' counts nothing.
export async function resolveCleanupHold(client, { cleanupLotId, outcome }) {
  const id = parseId(cleanupLotId, 'cleanup lot id');
  if (outcome !== 'verify' && outcome !== 'reject') {
    throw new ValidationError(`outcome must be verify or reject (got ${outcome})`);
  }
  const found = await client.query(
    `SELECT c.state, r.received_kg, r.collected_kg FROM cleanup_credits c
     LEFT JOIN cleanup_receipts r ON r.cleanup_lot_id = c.cleanup_lot_id
     WHERE c.cleanup_lot_id = $1 FOR UPDATE OF c`, [id]);
  if (found.rowCount === 0) throw new NotFoundError(`cleanup lot ${id} not found`);
  if (found.rows[0].state !== 'held') {
    throw new ConflictError(`cleanup lot ${id}'s credit is ${found.rows[0].state}; only a held credit can be resolved`);
  }
  const { rows } = await client.query(
    outcome === 'verify'
      ? `UPDATE cleanup_credits SET state = 'verified', credit_kg = round(least($2::numeric, $3::numeric) * site_factor, 2)
         WHERE cleanup_lot_id = $1 RETURNING *`
      : `UPDATE cleanup_credits SET state = 'rejected' WHERE cleanup_lot_id = $1 RETURNING *`,
    outcome === 'verify' ? [id, found.rows[0].received_kg, found.rows[0].collected_kg] : [id]
  );
  return rows[0];
}

export async function listCleanup(db) {
  const { rows } = await db.query(
    `SELECT l.id, l.lot_code, w.ward_code, l.waste_kind, l.collected_kg, l.collector_ref, l.collected_at,
            c.state, c.site_factor, c.credit_kg,
            r.facility_kind, r.received_kg, r.shortfall_pct, r.tolerance_pct, r.within_tolerance, r.received_at
     FROM cleanup_lots l
     JOIN wards w ON w.id = l.ward_id
     JOIN cleanup_credits c ON c.cleanup_lot_id = l.id
     LEFT JOIN cleanup_receipts r ON r.cleanup_lot_id = l.id
     ORDER BY l.id DESC`
  );
  const byState = { awaiting_receipt: 0, held: 0, verified: 0, rejected: 0 };
  let verifiedKg = 0;
  for (const row of rows) {
    byState[row.state] += 1;
    if (row.state === 'verified') verifiedKg += Math.round(Number(row.credit_kg) * 100);
  }
  return { lots: rows, totals: { unit: CLEANUP_UNIT, verifiedKg: verifiedKg / 100, byState } };
}
