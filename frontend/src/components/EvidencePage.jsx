import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { BAND_LABEL, CHECK_LABEL, FLAG_STATUS_LABEL, STATE_LABEL, fmtDemo, fmtDemoDate, fmtNum } from '../format.js';

// Audit evidence summary for one tradable lot (decisions.md D49): /evidence/<lot code>. A printable
// page of what the demo checked: lot, credit history, simulated MRF receipt, the audit run that
// released it, and every flag that covered it. Never a certificate: the label says who issues those.
// Every value here is synthetic or simulated (D5).

const STREAM_SHORT = { wet: 'Wet', dry: 'Dry', sanitary: 'Sanitary', special_care: 'Special care' };
const KIND_SHORT = { bulk_generator: 'bulk waste generator', recycler: 'recycler', producer: 'producer (EPR)' };

function codeFromPath() {
  const part = decodeURIComponent(window.location.pathname.replace(/^\/evidence\/?/, '')).trim();
  return part ? part.toUpperCase() : null;
}

const source = (s) => (s === 'vision_llm' ? 'from a photo scan (vision model, a spot check)' : s === 'demo_sample' ? 'from a photo scan (illustrated sample)' : 'set with the slider');
// The ward-log checks the audit runs (the MRF receipt and spot check are per lot and shown above).
const WARD_CHECKS = Object.entries(CHECK_LABEL).filter(([k]) => k !== 'mrf_receipt' && k !== 'spot_check').map(([, v]) => v);

export default function EvidencePage() {
  const code = codeFromPath();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!code) { setError('No lot code in the address. Open a lot from the buyer view.'); return; }
    document.title = `Audit evidence ${code} · Chhanni`;
    api.evidence(code).then(setData).catch((e) => setError(e.message));
  }, [code]);

  const e = data;
  return (
    <div className="page evidence-page">
      <header className="top no-print">
        <div>
          <h1>Audit evidence summary</h1>
          <p className="subtitle">One lot, what the demo checked · <a href="/">Back to the dashboard</a></p>
        </div>
        {e && <button className="primary" onClick={() => window.print()}>Print summary</button>}
      </header>
      <div className="banner" role="note">
        {e?.dataNotice ?? 'SYNTHETIC DATA: all wards, logs and lots are synthetic. No live MCD data.'}
      </div>
      {error && <p className="banner banner-error" role="alert">{error}</p>}
      {code && !e && !error && <p className="muted">Loading {code}…</p>}

      {e && (
        <article className="card evidence-sheet">
          <header className="evidence-head">
            <div className="mono evidence-code">{e.lot.lot_code}</div>
            <p className="evidence-warning"><strong>Not a certificate.</strong> {e.labels.notCertificate.replace(/^Audit evidence summary, not a certificate\. /, '')}.</p>
          </header>

          <h2>Lot</h2>
          <dl className="lot-facts">
            <dt>Ward</dt><dd>{e.lot.ward_code} (synthetic)</dd>
            <dt>SWM stream</dt><dd>{STREAM_SHORT[e.lot.swm_stream] ?? e.lot.swm_stream}, as declared at scan</dd>
            <dt>Declared weight</dt><dd className="mono">{fmtNum(e.lot.weight_kg)} kg</dd>
            <dt>Band</dt><dd>{BAND_LABEL[e.lot.band]} · {fmtNum(e.lot.contamination_pct, 1)}% contamination estimate {source(e.lot.photo_scan_source)}; placeholder rule, coarse bands only</dd>
            <dt>Spot check</dt>
            <dd>{!e.spotCheck?.selected ? 'Not drawn for a random spot check (lots without a photo are drawn at a placeholder rate)'
              : `Drawn at random; simulated check found ${BAND_LABEL[e.spotCheck.found_band] ?? '—'}${e.spotCheck.worse ? ', worse than declared' : ', no worse than declared'}`}</dd>
            <dt>Picker ID</dt><dd className="mono">{e.lot.picker_id ?? '—'}</dd>
            <dt>Scanned</dt><dd>{fmtDemo(e.lot.scanned_at)} (simulated date)</dd>
          </dl>

          <h2>MRF receipt</h2>
          {e.mrfReceipt ? (
            <dl className="lot-facts">
              <dt>Received</dt><dd><span className="mono">{fmtNum(e.mrfReceipt.received_kg)}</span> of {fmtNum(e.mrfReceipt.declared_kg)} kg declared, {fmtNum(e.mrfReceipt.shortfall_pct)}% short ({e.mrfReceipt.within_tolerance ? 'within' : 'outside'} the {fmtNum(e.mrfReceipt.tolerance_pct)}% placeholder tolerance)</dd>
              <dt>Source</dt><dd>Simulated: weight typed in for the demo, not from a weighbridge. Weight only; it says nothing about quality.</dd>
              <dt>Recorded</dt><dd>{fmtDemo(e.mrfReceipt.received_at)} (simulated date)</dd>
            </dl>
          ) : <p className="muted">No receipt.</p>}

          <h2>Audit</h2>
          {e.audit ? (
            <dl className="lot-facts">
              <dt>Released by</dt><dd>Audit run #{e.audit.run_id} over the ward log {fmtDemoDate(`${e.audit.period_start}T12:00:00+05:30`)} to {fmtDemoDate(`${e.audit.period_end}T12:00:00+05:30`)}</dd>
              <dt>Ward result</dt><dd>{e.audit.ward_flagged ? 'Ward flagged in this run' : 'Ward not flagged in this run'} · confidence score {fmtNum(e.audit.confidence_score, 2)} ({e.labels.confidence})</dd>
              <dt>Checks</dt><dd>Statistical checks on the synthetic ward log: {WARD_CHECKS.join('; ')}. They look for patterns in the ward's reported tonnage, not at this lot's material; moderate over-reporting is not reliably caught.</dd>
            </dl>
          ) : <p className="muted">No audit run recorded.</p>}

          <h2>Flags that covered this lot</h2>
          {e.flags.length === 0 ? <p>None.</p> : (
            <ul className="evidence-list">
              {e.flags.map((f) => (
                <li key={f.id}>#{f.id} {CHECK_LABEL[f.check_type] ?? f.check_type} · {FLAG_STATUS_LABEL[f.status] ?? f.status}{f.lot_level ? ' (this lot only)' : ' (ward and date)'}</li>
              ))}
            </ul>
          )}

          <h2>Credit</h2>
          <dl className="lot-facts">
            <dt>Credit</dt><dd>#{e.credit.id} · <span className="mono">{fmtNum(e.credit.credit_value)}</span> {e.unit} (placeholder unit and factors, {e.credit.pricing_version}) · {STATE_LABEL[e.credit.state]}</dd>
            <dt>History</dt>
            <dd>
              <ol className="evidence-list">
                {e.events.map((ev, i) => <li key={i}>{STATE_LABEL[ev.to_state] ?? ev.to_state}: {ev.reason}</li>)}
              </ol>
            </dd>
            <dt>Buyer</dt>
            <dd>{e.reservation ? `${e.reservation.status === 'purchased' ? 'Bought' : 'Reserved'} by ${e.reservation.buyer_ref} (synthetic ${KIND_SHORT[e.reservation.buyer_kind]}), simulated: no price, no money moved` : 'Not reserved'}</dd>
          </dl>
          <p className="fine">Synthetic demo data (Chhanni, Team TREX). Printed from the demo database; it proves only what the demo recorded.</p>
        </article>
      )}
    </div>
  );
}
