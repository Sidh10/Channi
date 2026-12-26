// Lot scanning: simulated scan -> placeholder band -> price -> lot + pending credit, in one
// transaction (decisions.md D15, D16, D17). Stores the classifier's and pricer's *returned*
// values so a stored lot always re-derives to the same band and value.
import { randomUUID } from 'node:crypto';
import { classifyContamination } from './banding.js';
import { priceLot } from './pricing.js';
import { issueCredit, listCredits } from './escrow.js';
import { withTransaction } from './db.js';
import { ConflictError, NotFoundError, ValidationError, parseId, parseTimestamp } from './errors.js';
import { recordStubPayout, DEFAULT_COLLECTOR } from './payouts.js';
import { spotCheckRate, isDrawn } from './spotChecks.js';

// Duplicate-entry guard (D46): a lot identical to one already entered (same ward, collector, picker,
// stream, weight and estimate, no photo) within this many minutes of it is refused with 409 unless
// the caller says it is a different lot (confirmDuplicate). Catches a double tap or a re-keyed lot,
// not a determined fraud (a changed weight gets through); the MRF receipt and the audit do the rest.
export const DUPLICATE_WINDOW_MIN = 10;

// The four source-segregation streams of the SWM Rules 2026 (PIB PRID 2246814; docs/data-sources.md).
// Recorded and shown on the lot and its label; banding and pricing don't use them (D39).
export const SWM_STREAMS = {
  wet: 'Wet waste', dry: 'Dry waste', sanitary: 'Sanitary waste', special_care: 'Special care waste',
};
export const SWM_STREAM_LABEL = 'SWM Rules 2026 source stream, as declared at scan; not used in banding or pricing';
export const PICKER_ID_LABEL = 'synthetic picker ID typed at scan; not checked against any registry or portal';
export const LOT_LABEL_NOTE =
  'QR label: a pointer to this lot\'s record in the demo database, not a custody trail, seal or certificate (SPEC "Out of scope")';
const PICKER_ID_RE = /^[A-Z0-9][A-Z0-9-]{2,31}$/;
const LOT_CODE_RE = /^LOT-[A-Z0-9-]{1,60}$/;

export function parseSwmStream(value) {
  if (value === undefined || value === null) return 'dry';
  if (typeof value !== 'string' || !Object.hasOwn(SWM_STREAMS, value)) {
    throw new ValidationError(`swmStream must be one of ${Object.keys(SWM_STREAMS).join(', ')}`);
  }
  return value;
}

export function parsePickerId(value) {
  if (value === undefined || value === null || value === '') return null;
  const id = typeof value === 'string' ? value.trim().toUpperCase() : null;
  if (id === null || !PICKER_ID_RE.test(id)) {
    throw new ValidationError('pickerId must be 3-32 letters, digits or hyphens, starting with a letter or digit');
  }
  return id;
}

// No database access: what a lot would earn. Drives the live slider (demo beat 1).
export function quoteLot({ weightKg, contaminationPct }) {
  const classification = classifyContamination(contaminationPct);
  const price = priceLot({ band: classification.band, weightKg });
  return { classification, price };
}

// With photoScanId, the contamination estimate comes from the stored photo scan (D24), not from the
// caller; a contaminationPct sent alongside it must match the scan's.
export async function submitLot(db, {
  wardCode, weightKg, contaminationPct, scannedAt, collectorRef, photoScanId, swmStream, pickerId, confirmDuplicate,
}) {
  const stream = parseSwmStream(swmStream);
  const picker = parsePickerId(pickerId);
  // The picker is paid when no other collector is named (D26: picker share goes to the collector; D39).
  const collector = collectorRef || picker || DEFAULT_COLLECTOR;
  const scanId = photoScanId === undefined || photoScanId === null ? null : parseId(photoScanId, 'photoScanId');
  const scanned = scannedAt === undefined ? new Date() : parseTimestamp(scannedAt, 'scannedAt');

  return withTransaction(async (client) => {
    let scan = null;
    if (scanId !== null) {
      const r = await client.query(
        `SELECT s.id, s.source, s.contamination_pct, l.id AS used_by
         FROM photo_scans s LEFT JOIN lots l ON l.photo_scan_id = s.id WHERE s.id = $1 FOR UPDATE OF s`, [scanId]);
      if (r.rowCount === 0) throw new ValidationError(`unknown photo scan ${scanId}`);
      if (r.rows[0].used_by !== null) throw new ConflictError(`photo scan ${scanId} already backs another lot`);
      scan = r.rows[0];
      if (contaminationPct !== undefined && contaminationPct !== null && Number(contaminationPct) !== scan.contamination_pct) {
        throw new ValidationError(`contaminationPct ${contaminationPct} differs from photo scan ${scanId} (${scan.contamination_pct})`);
      }
      contaminationPct = scan.contamination_pct;
    }
    const { classification, price } = quoteLot({ weightKg, contaminationPct });
    const ward = await client.query('SELECT id FROM wards WHERE ward_code = $1', [wardCode]);
    if (ward.rowCount === 0) throw new ValidationError(`unknown ward ${wardCode}`);
    if (scanId === null && confirmDuplicate !== true) {
      // Serialise entries per ward so two identical taps at once can't both pass the check.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`lot-entry:${wardCode}`]);
      const dup = await client.query(
        `SELECT lot_code, scanned_at FROM lots
         WHERE ward_id = $1 AND photo_scan_id IS NULL AND weight_kg = $2 AND contamination_pct = $3
           AND collector_ref = $4 AND swm_stream = $5 AND picker_id IS NOT DISTINCT FROM $6
           AND scanned_at BETWEEN $7::timestamptz - make_interval(mins => $8) AND $7::timestamptz + make_interval(mins => $8)
         ORDER BY id DESC LIMIT 1`,
        [ward.rows[0].id, price.weightKg, classification.contaminationPct, collector, stream, picker, scanned, DUPLICATE_WINDOW_MIN]
      );
      if (dup.rowCount > 0) {
        throw new ConflictError(
          `this looks like lot ${dup.rows[0].lot_code} entered again (same ward, collector, weight and estimate within `
          + `${DUPLICATE_WINDOW_MIN} minutes); nothing was saved. If it really is a different lot, enter it again marked as a different lot (confirmDuplicate)`,
          { duplicateOf: dup.rows[0].lot_code });
      }
    }
    const lotCode = `LOT-${wardCode}-${randomUUID().slice(0, 8).toUpperCase()}`;
    // Random spot check of the declared band (D47). A photo scan at entry already set the band, so not drawn.
    const rate = scanId === null ? spotCheckRate() : null;
    const drawn = rate !== null && isDrawn(lotCode, rate);
    const lot = await client.query(
      `INSERT INTO lots (lot_code, ward_id, weight_kg, band, band_source, contamination_pct,
                         collector_ref, data_origin, scanned_at, photo_scan_id, swm_stream, picker_id,
                         spot_check_selected, spot_check_rate)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'synthetic', $8, $9, $10, $11, $12, $13) RETURNING *`,
      [lotCode, ward.rows[0].id, price.weightKg, classification.band, classification.source,
       classification.contaminationPct, collector, scanned, scanId, stream, picker, drawn, rate]
    ).catch((err) => {
      // Two lots citing the same scan at once: the UNIQUE constraint wins the race (D24).
      if (err.code === '23505' && /photo_scan_id/.test(err.constraint ?? '')) {
        throw new ConflictError(`photo scan ${scanId} already backs another lot`);
      }
      // A different scan of the same exact photo (migration 010, D32).
      if (err.code === '23505' && err.constraint === 'lots_photo_image_sha256_key') {
        throw new ConflictError(`the photo in scan ${scanId} already backs another lot; one photo can back only one lot`);
      }
      throw err;
    });
    const credit = await issueCredit(client, lot.rows[0].id);
    if (credit.credit_value !== price.creditValue) {
      throw new Error(`stored credit value ${credit.credit_value} differs from quoted ${price.creditValue}`);
    }
    // Earn-as-you-Sort: fires when the lot is scanned and scored (SPEC item 6). Simulated only (D4, D20).
    const payout = await recordStubPayout(client, {
      lotId: lot.rows[0].id, credits: credit.credit_value, weightKg: lot.rows[0].weight_kg,
      collectorRef: lot.rows[0].collector_ref,
    });
    return { lot: lot.rows[0], credit, classification, price, payout, photoScan: scan };
  }, db);
}

// Resolve a lot code (what the QR label encodes) to the lot with its credit, escrow and receipt
// state. Read-only, so no operator token (D32). Codes are matched case-insensitively.
export async function getLotByCode(db, code) {
  const c = typeof code === 'string' ? code.trim().toUpperCase() : '';
  if (!LOT_CODE_RE.test(c)) throw new ValidationError('not a lot code (expected LOT-...)');
  const rows = await listCredits(db, { lotCode: c });
  if (rows.length === 0) throw new NotFoundError(`no lot ${c} in this demo database`);
  const { id: creditId, ...rest } = rows[0];
  return { ...rest, credit_id: creditId };
}
