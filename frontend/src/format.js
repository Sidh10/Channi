export const BAND_LABEL = {
  clean: 'Clean',
  mixed: 'Mixed',
  heavily_contaminated: 'Heavily contaminated',
};

export const STATE_LABEL = {
  pending: 'Pending · in escrow',
  matured: 'Matured',
  tradable: 'Tradable',
  clawed_back: 'Clawed back',
};

export const CHECK_LABEL = {
  benford: 'Benford first-digit test',
  roundness: 'Round-number excess',
  baseline: 'Above socio-economic baseline',
  baseline_daily: 'Single-day spike vs baseline',
  history: 'Jump vs its own past months',
  mrf_receipt: 'MRF receipt short of declared weight (simulated)',
  spot_check: 'Spot check found a worse band than declared (simulated)',
};

export const FLAG_STATUS_LABEL = {
  open: 'Open',
  under_inspection: 'Under inspection',
  confirmed: 'Confirmed',
  cleared: 'Cleared',
};

export function fmtNum(n, maxDigits = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return Number(n).toLocaleString('en-IN', { maximumFractionDigits: maxDigits });
}

const SUPERSCRIPT = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

// BH-adjusted p-value (q). Small values in scientific form: 5.4 × 10⁻⁴⁶. Never a percentage.
export function fmtQ(q) {
  if (q === null || q === undefined || Number.isNaN(q)) return '—';
  if (q === 0) return '< 10⁻³⁰⁰';
  if (q >= 0.001) return q.toFixed(3);
  const [mantissa, exp] = q.toExponential(1).split('e');
  const sup = String(Number(exp)).split('').map((c) => SUPERSCRIPT[c]).join('');
  return `${mantissa} × 10${sup}`;
}

// The same q split for markup: mantissa and exponent apart, so the exponent can be a real <sup>
// (fmtQ's Unicode superscripts spread out across monospace cells). Same value, same text when read aloud.
export function qParts(q) {
  if (q === null || q === undefined || Number.isNaN(q)) return { text: '—' };
  if (q === 0) return { prefix: '< 10', exp: '−300' };
  if (q >= 0.001) return { text: q.toFixed(3) };
  const [mantissa, exp] = q.toExponential(1).split('e');
  return { prefix: `${mantissa} × 10`, exp: String(Number(exp)).replace('-', '−') };
}

const IST = { timeZone: 'Asia/Kolkata' };

// The simulated demo clock, shown as an IST calendar date and time.
export function fmtDemo(iso) {
  return new Date(iso).toLocaleString('en-IN', {
    ...IST, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }) + ' IST';
}

export function fmtDemoDate(iso) {
  return new Date(iso).toLocaleDateString('en-IN', { ...IST, day: 'numeric', month: 'short', year: 'numeric' });
}

// Real wall-clock time, IST. No simulated clock is ever shown (decisions.md D41).
export function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString('en-IN', { ...IST, hour: '2-digit', minute: '2-digit' });
}

export function fmtSystem(ts) {
  return new Date(ts).toLocaleTimeString('en-IN', { ...IST, hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// Activity-log line for a simulated MRF receipt (D33): [text, tone].
export function receiptLog(lotCode, r) {
  const rc = r.receipt;
  const lot = `lot …${lotCode.split('-').at(-1)}`;
  if (r.flag) {
    return [`Simulated MRF receipt for ${lot}: received ${fmtNum(rc.received_kg)} of ${fmtNum(rc.declared_kg)} kg declared `
      + `(${fmtNum(rc.shortfall_pct)}% short, over the ${fmtNum(rc.tolerance_pct)}% placeholder tolerance) → flag #${r.flag.id} holds this lot only.`, 'warn'];
  }
  return [`Simulated MRF receipt for ${lot}: received ${fmtNum(rc.received_kg)} of ${fmtNum(rc.declared_kg)} kg declared, within the placeholder tolerance.`, 'info'];
}

// The "inspector finds it heavily contaminated" demo case (D47): a demo choice, not a measured figure.
export const SPOT_HEAVY_PCT = 40;

// Activity-log line for a simulated spot check of the declared band (D47).
export function spotCheckLog(lotCode, r) {
  const sc = r.spotCheck;
  const lot = `lot …${lotCode.split('-').at(-1)}`;
  if (r.flag) {
    return [`Simulated spot check of ${lot}: inspector's estimate ${fmtNum(sc.contamination_pct, 1)}% → ${BAND_LABEL[sc.found_band]}, `
      + `worse than the declared ${BAND_LABEL[sc.declared_band]} → flag #${r.flag.id} holds this lot only.`, 'warn'];
  }
  return [`Simulated spot check of ${lot}: inspector's estimate ${fmtNum(sc.contamination_pct, 1)}% → ${BAND_LABEL[sc.found_band]}, `
    + `no worse than the declared ${BAND_LABEL[sc.declared_band]}.`, 'info'];
}

// The synthetic-data line in plain sentence case. The API's dataNotice (same meaning, with its
// decisions.md reference) stays one tap away where there is room for it (D5, D41).
export const SYNTHETIC_LINE = 'Synthetic data: every ward, log and lot here is synthetic. No live MCD data.';
