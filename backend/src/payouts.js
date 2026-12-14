// Earn-as-you-Sort payout STUB (decisions.md D4, D20, D26): fires when a lot is scanned and scored, and
// only records/displays a simulated amount. No payment rail is called and no money moves;
// UPI_SANDBOX_KEY is deliberately unused.

import { QUALITY_FACTORS } from './pricing.js';

// Placeholder demo rate. Not a market price, subsidy rate or any real figure — label it wherever shown.
export const STUB_RATE_INR_PER_CREDIT = 1.0;

export const STUB_LABEL = 'Simulated UPI payout (sandbox stub, no money moves; placeholder rate)';

export const DEFAULT_COLLECTOR = 'SYN-COLLECTOR-01';
export const DEFAULT_GENERATOR = 'SYN-GENERATOR-01';
export const PLATFORM_REF = 'PLATFORM';

// Split (D26). The flat part is what the lot would earn in the worst band (weight x the heavily
// contaminated factor), so it doesn't depend on sorting quality; everything above it is the purity
// premium. Both the floor and the 40 / 40 / 20 shares are PLACEHOLDER design parameters, not a
// statutory value, a CPCB/EBWGR rate or any agreed split.
export const PREMIUM_SHARES = Object.freeze({
  picker_premium: 40,
  generator_premium: 40,
  platform_premium: 20,
});
export const SPLIT_LABEL =
  'Placeholder split: flat part = worst-band value; purity premium 40% picker / 40% generator / 20% platform (design parameters, not a statutory or agreed rate)';

const round2 = (x) => Math.round(x * 100) / 100;

// Pure: amount in rupees, split so the parts add up to the payout to the paisa.
export function splitPayout({ amountInr, credits, weightKg }) {
  if (!(credits > 0) || !(weightKg > 0)) {
    return { flatInr: amountInr, premiumInr: 0, shares: { picker_premium: 0, generator_premium: 0, platform_premium: 0 } };
  }
  const floorCredits = Math.min(credits, weightKg * QUALITY_FACTORS.heavily_contaminated);
  const flatInr = Math.min(amountInr, round2(amountInr * (floorCredits / credits)));
  const premiumInr = round2(amountInr - flatInr);
  const picker = round2(premiumInr * PREMIUM_SHARES.picker_premium / 100);
  const generator = round2(premiumInr * PREMIUM_SHARES.generator_premium / 100);
  const platform = round2(premiumInr - picker - generator); // remainder, so the sum is exact
  return { flatInr, premiumInr, shares: { picker_premium: picker, generator_premium: generator, platform_premium: platform } };
}

export async function recordStubPayout(client, { lotId, credits, weightKg, collectorRef, generatorRef }) {
  const amount = Number((credits * STUB_RATE_INR_PER_CREDIT).toFixed(2));
  const collector = collectorRef || DEFAULT_COLLECTOR;
  const { rows } = await client.query(
    `INSERT INTO stub_payouts (lot_id, collector_ref, credits, rate_inr_per_credit, amount_inr)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [lotId, collector, credits, STUB_RATE_INR_PER_CREDIT, amount]
  );
  const payout = rows[0];
  const split = splitPayout({ amountInr: amount, credits, weightKg });
  const recipients = {
    flat: collector,
    picker_premium: collector,
    generator_premium: generatorRef || DEFAULT_GENERATOR,
    platform_premium: PLATFORM_REF,
  };
  const parts = [
    ['flat', null, split.flatInr],
    ...Object.entries(split.shares).map(([role, inr]) => [role, PREMIUM_SHARES[role], inr]),
  ];
  const shares = [];
  for (const [role, pct, inr] of parts) {
    const r = await client.query(
      `INSERT INTO stub_payout_shares (payout_id, role, recipient_ref, premium_pct, amount_inr)
       VALUES ($1, $2, $3, $4, $5) RETURNING role, recipient_ref, premium_pct, amount_inr, status`,
      [payout.id, role, recipients[role], pct, inr]
    );
    shares.push(r.rows[0]);
  }
  return { ...payout, label: STUB_LABEL, splitLabel: SPLIT_LABEL, shares };
}
