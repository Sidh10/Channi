// Lot scanning: simulated scan -> placeholder band -> price -> lot + pending credit, in one
// transaction (decisions.md D15, D16, D17). Stores the classifier's and pricer's *returned*
// values so a stored lot always re-derives to the same band and value.
import { randomUUID } from 'node:crypto';
import { classifyContamination } from './banding.js';
import { priceLot } from './pricing.js';
import { issueCredit } from './escrow.js';
import { withTransaction } from './db.js';
import { ConflictError, ValidationError, parseId, parseTimestamp } from './errors.js';
import { recordStubPayout, DEFAULT_COLLECTOR } from './payouts.js';

// No database access: what a lot would earn. Drives the live slider (demo beat 1).
export function quoteLot({ weightKg, contaminationPct }) {
  const classification = classifyContamination(contaminationPct);
  const price = priceLot({ band: classification.band, weightKg });
  return { classification, price };
}

// With photoScanId, the contamination estimate comes from the stored photo scan (D24), not from the
// caller; a contaminationPct sent alongside it must match the scan's.
export async function submitLot(db, { wardCode, weightKg, contaminationPct, scannedAt, collectorRef = DEFAULT_COLLECTOR, photoScanId }) {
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
    const lotCode = `LOT-${wardCode}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const lot = await client.query(
      `INSERT INTO lots (lot_code, ward_id, weight_kg, band, band_source, contamination_pct,
                         collector_ref, data_origin, scanned_at, photo_scan_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'synthetic', $8, $9) RETURNING *`,
      [lotCode, ward.rows[0].id, price.weightKg, classification.band, classification.source,
       classification.contaminationPct, collectorRef, scanned, scanId]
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
