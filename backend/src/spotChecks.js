// Random spot checks of the declared band (decisions.md D47, migration 017).
// Most lots' bands are declared at handover (the slider estimate). When a lot is created, a
// placeholder share of those lots is drawn for a spot check. The draw is a hash of the lot code,
// which carries a random part (lots.js), so neither the collector nor the operator can choose which
// lots are checked, and anyone can recompute the draw from the code. A drawn lot's credit can't
// become tradable until its spot check is recorded; a check that finds a worse band than declared
// opens a lot-level flag holding only that lot (same inspect / confirm / clear workflow as D33).
// A lot whose band came from a photo scan at entry is not drawn: the photo already set its band.
//
// SIMULATED: the operator types the inspector's contamination estimate. No inspector, MRF system
// or custody chain exists (SPEC "Out of scope"), so this shows the mechanism, not evidence.
import { createHash } from 'node:crypto';
import { classifyContamination } from './banding.js';
import { ConflictError, NotFoundError, ValidationError, parseId, parseTimestamp } from './errors.js';
import { LOCAL_TZ } from './escrow.js';

// Placeholder: 1 lot in 5. A demo design parameter (what a pilot could afford to check), not a
// standard or a measured figure. SPOT_CHECK_RATE (0 to 1) overrides it; 0 switches the draw off.
export const SPOT_CHECK_DEFAULT_RATE = 0.2;
export const SPOT_CHECK_RATE_LABEL = 'placeholder sampling rate, not a standard or a measured figure';
export const SPOT_CHECK_RECORD_LABEL =
  'Simulated spot check: the inspector\'s contamination estimate is typed in for the demo; no real inspection';
export const SPOT_CHECK_DRAW_LABEL =
  'drawn from a hash of the random lot code when the lot is created, so nobody can choose which lots are checked';

const BAND_RANK = { clean: 0, mixed: 1, heavily_contaminated: 2 };

export function spotCheckRate(env = process.env) {
  const raw = env.SPOT_CHECK_RATE;
  if (raw === undefined || raw === '') return SPOT_CHECK_DEFAULT_RATE;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 1) throw new Error(`SPOT_CHECK_RATE must be between 0 and 1 (got ${raw})`);
  return Math.round(n * 1000) / 1000;
}

// The draw: first 32 bits of SHA-256(lot code) as a fraction of 2^32, below the rate.
export function drawFraction(lotCode) {
  return createHash('sha256').update(lotCode).digest().readUInt32BE(0) / 2 ** 32;
}

export function isDrawn(lotCode, rate) {
  return rate > 0 && drawFraction(lotCode) < rate;
}

// Chance that at least one of n drawn-or-not lots is checked, at this rate: 1 - (1 - rate)^n.
// Arithmetic from the placeholder rate, for the dashboard's "what this deters" line.
export function chanceAtLeastOneChecked(rate, n) {
  return 1 - (1 - rate) ** n;
}

// Runs on the caller's client (wrap it in a transaction): locks the lot, opens a flag if the check
// finds a worse band, and inserts the check. One spot check per lot. Any lot can be checked (an
// inspector may also pick a lot by hand); only drawn lots need one before they can trade.
export async function recordSpotCheck(client, { lotId, contaminationPct, checkedAt }) {
  const id = parseId(lotId, 'lot id');
  const at = checkedAt === undefined ? new Date() : parseTimestamp(checkedAt, 'checkedAt');
  const found = classifyContamination(contaminationPct); // validates 0-100

  const lot = await client.query(
    `SELECT l.id, l.ward_id, l.band, l.lot_code, l.scanned_at, l.spot_check_selected,
            (l.scanned_at AT TIME ZONE $2)::date::text AS scan_day,
            EXISTS (SELECT 1 FROM spot_checks s WHERE s.lot_id = l.id) AS has_check,
            (SELECT c.state FROM credits c WHERE c.lot_id = l.id) AS credit_state
     FROM lots l WHERE l.id = $1 FOR UPDATE OF l`,
    [id, LOCAL_TZ]
  );
  if (lot.rowCount === 0) throw new NotFoundError(`lot ${id} not found`);
  const l = lot.rows[0];
  if (l.has_check) throw new ConflictError(`lot ${id} already has a spot check; spot checks are immutable`);
  if (l.credit_state === 'tradable' || l.credit_state === 'clawed_back') {
    throw new ConflictError(`lot ${id}'s credit is already ${l.credit_state}; a spot check can no longer change it`);
  }
  if (at < l.scanned_at) throw new ValidationError(`checkedAt ${at.toISOString()} is before the lot was scanned`);

  const worse = BAND_RANK[found.band] > BAND_RANK[l.band];
  let flag = null;
  if (worse) {
    const details = {
      label: SPOT_CHECK_RECORD_LABEL, lot_code: l.lot_code, declared_band: l.band, found_band: found.band,
      contamination_pct: found.contaminationPct, drawn: l.spot_check_selected,
    };
    const f = await client.query(
      `INSERT INTO audit_flags (ward_id, lot_id, check_type, period_start, period_end, score, details)
       VALUES ($1, $2, 'spot_check', $3, $3, NULL, $4) RETURNING *`,
      [l.ward_id, id, l.scan_day, details]
    );
    flag = f.rows[0];
  }

  const r = await client.query(
    `INSERT INTO spot_checks (lot_id, declared_band, found_band, contamination_pct, worse, flag_id, checked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [id, l.band, found.band, found.contaminationPct, worse, flag?.id ?? null, at]
  ).catch((err) => {
    if (err.code === '23505' && err.constraint === 'spot_checks_lot_id_key') {
      throw new ConflictError(`lot ${id} already has a spot check; spot checks are immutable`);
    }
    throw err;
  });
  return { spotCheck: r.rows[0], flag };
}
