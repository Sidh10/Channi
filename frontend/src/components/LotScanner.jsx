import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { BAND_LABEL, SPOT_HEAVY_PCT, fmtNum, receiptLog, spotCheckLog } from '../format.js';
import PhotoScan from './PhotoScan.jsx';

// Simulated MRF receipt to record right after the scan (D33). 'short' = the demo's 20%-short case.
const RECEIPT_OPTIONS = {
  match: 'MRF receives the declared weight',
  short: 'MRF receives 20% less (over-declared lot)',
  later: 'Record the receipt later (from the ledger)',
};
const SHORT_FACTOR = 0.8; // demo choice for the "short" case, not a measured figure

// Simulated spot check if the lot is drawn (D47). 'heavy' = the inspector finds 40%, a demo choice.
const SPOT_OPTIONS = {
  agree: 'Inspector agrees with the declared estimate',
  heavy: 'Inspector finds it heavily contaminated (40%)',
  later: 'Record the spot check later (from the ledger)',
};

// Rupee amount of one share of a scan's simulated payout (D26).
const shareInr = (scan, role) => (scan.payout.shares.find((x) => x.role === role)?.amount_inr ?? 0).toFixed(2);

// Demo beat 1: the credit value changes live as only the contamination estimate changes.
export default function LotScanner({ wards, meta, demoNow, defaultWard, onScanned, log, appBusy, outsideWindow }) {
  const [wardCode, setWardCode] = useState(defaultWard);
  const [weightKg, setWeightKg] = useState(250);
  const [pct, setPct] = useState(5);
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [lastScan, setLastScan] = useState(null);
  // A stored photo scan backing the current estimate (D24). Moving the slider makes it a manual estimate.
  const [photoScan, setPhotoScan] = useState(null);
  const [receipt, setReceipt] = useState('match');
  const [spot, setSpot] = useState('agree');
  // Set when the API refused the lot as a likely duplicate (D46): the lot code it matched.
  const [duplicateOf, setDuplicateOf] = useState(null);
  // SWM Rules 2026 stream and synthetic picker ID, recorded on the lot and its QR label (D39).
  const [swmStream, setSwmStream] = useState('dry');
  const [pickerId, setPickerId] = useState('SYN-WP-0001');

  function applyPhotoScan(r) {
    setPhotoScan(r);
    setPct(r.contaminationPct);
  }

  useEffect(() => {
    if (!wardCode && defaultWard) setWardCode(defaultWard);
  }, [defaultWard, wardCode]);

  useEffect(() => {
    let stale = false;
    const t = setTimeout(() => {
      api.quote({ weightKg: Number(weightKg), contaminationPct: Number(pct) })
        .then((q) => { if (!stale) { setQuote(q); setError(null); } })
        .catch((e) => { if (!stale) { setQuote(null); setError(e.message); } });
    }, 80);
    return () => { stale = true; clearTimeout(t); };
  }, [weightKg, pct]);

  const cut = meta?.placeholders.bandCutoffsPct;
  const band = quote?.classification.band;

  async function scan({ confirmDuplicate = false } = {}) {
    setBusy(true);
    setDuplicateOf(null);
    try {
      const r = await api.submitLot({
        wardCode, weightKg: Number(weightKg), scannedAt: demoNow, swmStream,
        ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
        ...(pickerId.trim() ? { pickerId: pickerId.trim() } : {}),
        ...(photoScan ? { photoScanId: photoScan.scanId } : { contaminationPct: Number(pct) }),
      });
      const how = photoScan ? `photo scan #${photoScan.scanId}, ${photoScan.source === 'demo_sample' ? 'illustrated sample' : 'vision-model estimate'}` : 'simulated scan';
      setPhotoScan(null);
      log(`Lot ${r.lot.lot_code} scanned in ${wardCode}: ${BAND_LABEL[r.lot.band]} (${how}), ${fmtNum(r.credit.credit_value)} credits → credit #${r.credit.id} pending in escrow. `
        + `Simulated UPI payout ₹${r.payout.amount_inr.toFixed(2)} to ${r.payout.collector_ref} (sandbox stub, no money moved).`);
      setLastScan(r);
      if (receipt !== 'later') {
        const kg = receipt === 'short' ? Math.round(r.lot.weight_kg * SHORT_FACTOR * 100) / 100 : r.lot.weight_kg;
        try {
          log(...receiptLog(r.lot.lot_code, await api.mrfReceipt(r.lot.id, { receivedKg: kg, receivedAt: demoNow })));
        } catch (e) {
          log(`Lot scanned, but the simulated MRF receipt was not recorded: ${e.message}. Record it from the ledger.`, 'error');
        }
      }
      if (r.lot.spot_check_selected) {
        if (spot === 'later') {
          log(`Lot …${r.lot.lot_code.split('-').at(-1)} was drawn at random for a spot check; record it from the ledger before the credit can trade.`, 'warn');
        } else {
          const pctFound = spot === 'heavy' ? SPOT_HEAVY_PCT : r.lot.contamination_pct;
          try {
            log(`Lot …${r.lot.lot_code.split('-').at(-1)} was drawn at random for a spot check.`, 'warn');
            log(...spotCheckLog(r.lot.lot_code, await api.spotCheck(r.lot.id, { contaminationPct: pctFound, checkedAt: demoNow })));
          } catch (e) {
            log(`Lot drawn for a spot check, but the simulated check was not recorded: ${e.message}. Record it from the ledger.`, 'error');
          }
        }
      }
      onScanned();
    } catch (e) {
      setError(e.message);
      if (e.duplicateOf) setDuplicateOf(e.duplicateOf);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <header className="card-head">
        <h2><span className="step">1</span> Scan a lot</h2>
        <span className="tag tag-mock">{meta?.placeholders.bandingSource ?? 'Simulated scan'}</span>
      </header>

      <div className="scanner-inputs">
        <label>
          Ward
          <select value={wardCode ?? ''} onChange={(e) => setWardCode(e.target.value)}>
            {wards.map((w) => <option key={w.ward_code} value={w.ward_code}>{w.ward_code} · {w.name}</option>)}
          </select>
        </label>
        <label>
          Lot weight (kg)
          <input type="number" min="0.01" step="0.01" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
        </label>
        <label title={meta?.placeholders.swmStreams?.label}>
          SWM 2026 stream
          <select value={swmStream} onChange={(e) => setSwmStream(e.target.value)}>
            {Object.entries(meta?.placeholders.swmStreams?.values ?? { dry: 'Dry waste' }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label title={meta?.placeholders.pickerId?.label}>
          Picker ID (synthetic)
          <input type="text" className="mono" value={pickerId} maxLength={32} onChange={(e) => setPickerId(e.target.value.toUpperCase())}
            placeholder="optional" spellCheck={false} />
        </label>
      </div>
      <p className="fine scanner-fields-note">
        Stream: {meta?.placeholders.swmStreams?.label ?? 'recorded only'}. Picker ID: {meta?.placeholders.pickerId?.label ?? 'synthetic'};
        the simulated payout goes to it when filled in.
      </p>

      <PhotoScan meta={meta} disabled={busy || appBusy} onResult={applyPhotoScan} log={log} />

      <label className="slider-label" htmlFor="contamination">
        Estimated contamination: <strong>{fmtNum(Number(pct), 1)}%</strong>{' '}
        {photoScan ? <>of visible items, from photo scan #{photoScan.scanId}</> : <>of lot weight (manual estimate)</>}
      </label>
      <div className="slider-wrap">
        <input id="contamination" type="range" min="0" max="100" step="0.5" value={pct}
          onChange={(e) => { setPct(e.target.value); setPhotoScan(null); }} aria-describedby="cutoff-note"
          aria-valuetext={`${pct}% contamination${band ? `, ${BAND_LABEL[band]}` : ''}`} />
        {cut && (
          <div className="zones" aria-hidden="true">
            <div className="zone zone-clean" style={{ width: `${cut.cleanBelowPct}%` }} />
            <div className="zone zone-mixed" style={{ width: `${cut.heavyFromPct - cut.cleanBelowPct}%` }} />
            <div className="zone zone-heavy" style={{ width: `${100 - cut.heavyFromPct}%` }} />
          </div>
        )}
      </div>
      {cut && (
        <p id="cutoff-note" className="fine">
          Bands: clean &lt; {cut.cleanBelowPct}% · mixed {cut.cleanBelowPct}–{cut.heavyFromPct}% · heavily contaminated ≥ {cut.heavyFromPct}% — {cut.label}. Applied to the estimate: % of lot weight (slider) or % of visible items (photo scan).
        </p>
      )}

      <div className="quote" aria-live="polite">
        {quote ? (
          <>
            <span className={`band band-${band}`}>{BAND_LABEL[band]}</span>
            <div className="quote-value">
              <span className="big">{fmtNum(quote.price.creditValue)}</span>
              <span className="unit">credits · {meta?.placeholders.creditUnit.value}</span>
            </div>
            <p className="fine">
              {fmtNum(quote.price.weightKg)} kg × quality factor {quote.price.qualityFactor.toFixed(1)} ({meta?.placeholders.qualityFactors.label}).
              Unit: {meta?.placeholders.creditUnit.label}.
            </p>
          </>
        ) : <p className="muted">{error ?? 'Pricing…'}</p>}
      </div>

      <label className="receipt-choice">
        Simulated MRF receipt:{' '}
        <select value={receipt} onChange={(e) => setReceipt(e.target.value)}>
          {Object.entries(RECEIPT_OPTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <span className="fine receipt-note">{meta?.placeholders.mrfReceipt?.label}. A receipt more than {meta?.placeholders.mrfReceipt?.tolerancePct}% short
          ({meta?.placeholders.mrfReceipt?.toleranceLabel}) holds the lot's credit; a credit needs its receipt to become tradable.</span>
      </label>

      {meta?.placeholders.lotSpotCheck && (
        <label className="receipt-choice">
          Simulated spot check, if drawn:{' '}
          <select value={spot} onChange={(e) => setSpot(e.target.value)}>
            {Object.entries(SPOT_OPTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <span className="fine receipt-note">About {Math.round(meta.placeholders.lotSpotCheck.rate * 100)}% of lots without a photo
            ({meta.placeholders.lotSpotCheck.rateLabel}) are {meta.placeholders.lotSpotCheck.drawLabel}. A drawn lot needs its spot check to
            become tradable; a worse band than declared holds the lot's credit. {meta.placeholders.lotSpotCheck.label}.</span>
        </label>
      )}

      <div className="actions">
        <button className="primary" onClick={() => scan()} disabled={busy || appBusy || !quote || !wardCode}>
          {busy ? 'Scanning…' : 'Scan lot into escrow'}
        </button>
        {error && quote && <span className="error">{error}</span>}
        {duplicateOf && (
          <button onClick={() => scan({ confirmDuplicate: true })} disabled={busy || appBusy}>It's a different lot: scan anyway</button>
        )}
      </div>
      {lastScan && (
        <div className="receipt">
          <strong>Earn-as-you-Sort:</strong> simulated UPI payout of ₹{lastScan.payout.amount_inr.toFixed(2)} to{' '}
          {lastScan.payout.collector_ref} for lot …{lastScan.lot.lot_code.split('-').at(-1)} (credit #{lastScan.credit.id}).{' '}
          <a href={`/lot/${lastScan.lot.lot_code}`} target="_blank" rel="noreferrer">Print QR label</a>
          {lastScan.payout.shares?.length > 0 && (
            <div className="split">
              Split: flat ₹{shareInr(lastScan, 'flat')} to {lastScan.payout.collector_ref} · purity premium{' '}
              ₹{(['picker_premium', 'generator_premium', 'platform_premium']
                .reduce((a, r) => a + Number(shareInr(lastScan, r)), 0)).toFixed(2)}: picker ₹{shareInr(lastScan, 'picker_premium')},
              generator ₹{shareInr(lastScan, 'generator_premium')}, platform ₹{shareInr(lastScan, 'platform_premium')}.
            </div>
          )}
          <div className="fine">{meta?.placeholders.stubPayoutRate.label} (₹{meta?.placeholders.stubPayoutRate.value.toFixed(2)} per credit).</div>
          {meta?.placeholders.payoutSplit && <div className="fine">{meta.placeholders.payoutSplit.label}.</div>}
        </div>
      )}
      {outsideWindow && (
        <p className="warning" role="alert">
          The demo clock is past the end of the synthetic log ({outsideWindow}). Lots scanned now fall outside every audit
          window, so they will mature but never be held or become tradable. Use Reset demo to rewind the clock.
        </p>
      )}
    </section>
  );
}
