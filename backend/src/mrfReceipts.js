// Simulated MRF-receipt reconciliation per lot (decisions.md D33, migration 011).
// The collector declares a lot weight at scan; later the materials recovery facility (MRF) records
// the weight it received. If the MRF received less than declared by more than a placeholder
// tolerance, a lot-level audit flag opens and holds that lot's credit, through the same
// inspect / confirm / clear workflow as ward flags (D17). The check is one-sided, like the
// baseline (D13): only over-declaration is flagged.
//
// SIMULATED: in this demo the operator types the received weight in. No weighbridge, MRF system
// or custody chain exists (SPEC "Out of scope"), so this shows the mechanism, not real evidence.
import { ConflictError, NotFoundError, ValidationError, parseId, parseTimestamp } from './errors.js';
import { LOCAL_TZ } from './escrow.js';

// Placeholder: how far below the declared weight a receipt may be before the lot is flagged.
// A demo design parameter (moisture loss, scale resolution), not a weighbridge or regulatory standard.
export const MRF_TOLERANCE_PCT = 5;
export const MRF_TOLERANCE_LABEL = 'placeholder tolerance, not a weighbridge or regulatory standard';
export const MRF_RECEIPT_LABEL = 'Simulated MRF receipt: weight typed in for the demo, not from a weighbridge';

const MAX_KG = 99999999.99; // NUMERIC(10,2)

function parseKg(value) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > MAX_KG) {
    throw new ValidationError(`receivedKg must be a positive number of kg (got ${value})`);
  }
  const kg = Math.round(n * 100) / 100;
  if (kg <= 0) throw new ValidationError(`receivedKg rounds to 0 kg (got ${value})`);
  return kg;
}

// Runs on the caller's client (wrap it in a transaction): locks the lot, opens a flag if the
// receipt is short, and inserts the receipt. One receipt per lot.
export async function recordMrfReceipt(client, { lotId, receivedKg, receivedAt }) {
  const id = parseId(lotId, 'lot id');
  const kg = parseKg(receivedKg);
  const at = receivedAt === undefined ? new Date() : parseTimestamp(receivedAt, 'receivedAt');

  const lot = await client.query(
    `SELECT l.id, l.ward_id, l.weight_kg, l.scanned_at, l.lot_code,
            (l.scanned_at AT TIME ZONE $2)::date::text AS scan_day,
            EXISTS (SELECT 1 FROM mrf_receipts r WHERE r.lot_id = l.id) AS has_receipt,
            (SELECT c.state FROM credits c WHERE c.lot_id = l.id) AS credit_state
     FROM lots l WHERE l.id = $1 FOR UPDATE OF l`,
    [id, LOCAL_TZ]
  );
  if (lot.rowCount === 0) throw new NotFoundError(`lot ${id} not found`);
  const l = lot.rows[0];
  if (l.has_receipt) throw new ConflictError(`lot ${id} already has an MRF receipt; receipts are immutable`);
  // A settled credit can't be held any more, so a receipt now would open a flag that holds nothing.
  if (l.credit_state === 'tradable' || l.credit_state === 'clawed_back') {
    throw new ConflictError(`lot ${id}'s credit is already ${l.credit_state}; a receipt can no longer change it`);
  }
  if (at < l.scanned_at) throw new ValidationError(`receivedAt ${at.toISOString()} is before the lot was scanned`);

  const declared = Number(l.weight_kg);
  // Rounded to 2 dp first, and the rounded value is what is stored and compared (the DB CHECK uses it
  // too), so 95.00 of 100.00 is exactly 5% and passes; a true shortfall just under 5.005% also passes.
  const shortfallPct = Math.round(((declared - kg) / declared) * 10000) / 100;
  const within = shortfallPct <= MRF_TOLERANCE_PCT;

  let flag = null;
  if (!within) {
    const details = {
      label: MRF_RECEIPT_LABEL, lot_code: l.lot_code, declared_kg: declared, received_kg: kg,
      shortfall_pct: shortfallPct, tolerance_pct: MRF_TOLERANCE_PCT, tolerance_label: MRF_TOLERANCE_LABEL,
    };
    const f = await client.query(
      `INSERT INTO audit_flags (ward_id, lot_id, check_type, period_start, period_end, score, details)
       VALUES ($1, $2, 'mrf_receipt', $3, $3, NULL, $4) RETURNING *`,
      [l.ward_id, id, l.scan_day, details]
    );
    flag = f.rows[0];
  }

  const r = await client.query(
    `INSERT INTO mrf_receipts (lot_id, received_kg, declared_kg, shortfall_pct, tolerance_pct, within_tolerance, flag_id, received_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [id, kg, declared, shortfallPct, MRF_TOLERANCE_PCT, within, flag?.id ?? null, at]
  ).catch((err) => {
    if (err.code === '23505' && err.constraint === 'mrf_receipts_lot_id_key') {
      throw new ConflictError(`lot ${id} already has an MRF receipt; receipts are immutable`);
    }
    throw err;
  });
  return { receipt: r.rows[0], flag };
}
