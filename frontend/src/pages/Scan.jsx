import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Printer, SlidersHorizontal, X } from 'lucide-react';
import { api } from '../api.js';
import { BAND_LABEL, fmtNum, receiptLog } from '../format.js';
import { Link } from '../router.jsx';
import Viewfinder from '../components/Viewfinder.jsx';
import Info from '../components/Info.jsx';

// Beat 1 (decisions.md D7, D24, D41): photo in, contamination estimate out, credit value follows.
// Simulated MRF receipt recorded right after issuing (D33); 'short' is the demo's 20%-short case.
const RECEIPT = { match: 'Matches', short: '20% short', later: 'Later' };
const SHORT_FACTOR = 0.8; // demo choice for the "short" case, not a measured figure
const STREAM_NAME = { plastic: 'Plastic', paper: 'Paper', metal: 'Metal', glass: 'Glass' };

const shareInr = (r, role) => r.payout.shares?.find((x) => x.role === role)?.amount_inr ?? 0;

function Elapsed() {
  const [s, setS] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setS((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return <span>{s} s</span>;
}

function BandMeter({ pct, cut, onChange }) {
  const band = pct < cut.cleanBelowPct ? 'clean' : pct < cut.heavyFromPct ? 'mixed' : 'heavy';
  return (
    <div className="meter">
      <div className="meter-track" aria-hidden="true">
        <div className="seg tone-clean" style={{ width: `${cut.cleanBelowPct}%` }} />
        <div className="seg tone-mixed" style={{ width: `${cut.heavyFromPct - cut.cleanBelowPct}%` }} />
        <div className="seg tone-heavy" style={{ width: `${100 - cut.heavyFromPct}%` }} />
        <div className={`meter-pin tone-${band}`} style={{ left: `${Math.min(100, Math.max(0, pct))}%` }} />
      </div>
      <input type="range" className="meter-input" min="0" max="100" step="0.5" value={pct}
        onChange={(e) => onChange(Number(e.target.value))} aria-label="Contamination estimate, percent"
        aria-valuetext={`${pct}% contamination`} />
      <div className="meter-scale mono" aria-hidden="true">
        <span>0</span>
        <span style={{ left: `${cut.cleanBelowPct}%` }}>{cut.cleanBelowPct}</span>
        <span style={{ left: `${cut.heavyFromPct}%` }}>{cut.heavyFromPct}</span>
        <span>100%</span>
      </div>
    </div>
  );
}

export default function Scan({ meta, wards, defaultWard, simNow, busy: appBusy, log, onIssued, pastLogs }) {
  const p = meta?.placeholders;
  const cut = p?.bandCutoffsPct;
  const uploadOff = meta?.photoUpload?.enabled === false;

  const [stream, setStream] = useState('plastic');
  const [still, setStill] = useState(null);
  const [phase, setPhase] = useState('ready'); // ready | scanning | estimate | issued
  const [scan, setScan] = useState(null); // photo scan backing the estimate, null = set by hand
  const [pct, setPct] = useState(5);
  const [scanError, setScanError] = useState(null);
  const [samples, setSamples] = useState([]);

  const [wardCode, setWardCode] = useState(defaultWard);
  const [weightKg, setWeightKg] = useState(250);
  const [swmStream, setSwmStream] = useState('dry');
  const [pickerId, setPickerId] = useState('SYN-WP-0001');
  const [receipt, setReceipt] = useState('match');
  const [quote, setQuote] = useState(null);
  const [issuing, setIssuing] = useState(false);
  const [issued, setIssued] = useState(null);
  const [issueError, setIssueError] = useState(null);
  const scanSeq = useRef(0);
  const rightRef = useRef(null);

  // Single-column layouts (phones, narrow windows): bring the result into view as it changes.
  useEffect(() => {
    if (phase === 'ready' || window.innerWidth > 1180) return;
    rightRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [phase]);

  useEffect(() => { api.scanSamples().then((r) => setSamples(r.samples)).catch(() => {}); }, []);
  useEffect(() => { if (!wardCode && defaultWard) setWardCode(defaultWard); }, [defaultWard, wardCode]);

  useEffect(() => {
    if (phase !== 'estimate') return undefined;
    let stale = false;
    const t = setTimeout(() => {
      api.quote({ weightKg: Number(weightKg), contaminationPct: Number(pct) })
        .then((q) => { if (!stale) { setQuote(q); setIssueError(null); } })
        .catch((e) => { if (!stale) { setQuote(null); setIssueError(e.message); } });
    }, 80);
    return () => { stale = true; clearTimeout(t); };
  }, [weightKg, pct, phase]);

  async function runScan(fn, preview) {
    const seq = ++scanSeq.current;
    setStill(preview);
    setPhase('scanning');
    setScanError(null);
    setIssued(null);
    try {
      const r = await fn();
      if (seq !== scanSeq.current) return;
      setScan(r);
      setPct(r.contaminationPct);
      setPhase('estimate');
      const via = r.source === 'demo_sample' ? 'illustrated sample' : `${r.model}${r.cached ? ', saved answer' : ''}`;
      log(`Photo scan #${r.scanId} (${via}): ${r.itemsOutsideStream} of ${r.itemsCounted} items outside ${r.stream} → ${fmtNum(r.contaminationPct, 1)}%.`);
    } catch (e) {
      if (seq !== scanSeq.current) return;
      setScanError(e.message);
      setPhase('ready');
    }
  }

  const onImage = (img) => runScan(
    () => api.scanPhoto({ imageBase64: img.imageBase64, mediaType: img.mediaType, stream }), img.previewUrl,
  );
  const onSample = (s) => runScan(() => api.scanSample(s.id), s.image);

  function retake() {
    scanSeq.current += 1;
    setStill(null);
    setScan(null);
    setScanError(null);
    setIssued(null);
    setPhase('ready');
  }

  function byHand() {
    setScan(null);
    setPhase('estimate');
    setIssued(null);
  }

  function slide(v) {
    setPct(v);
    setScan(null); // a moved estimate is a manual one, not the photo's
  }

  async function issue() {
    setIssuing(true);
    setIssueError(null);
    try {
      const r = await api.submitLot({
        wardCode, weightKg: Number(weightKg), scannedAt: simNow, swmStream,
        ...(pickerId.trim() ? { pickerId: pickerId.trim() } : {}),
        ...(scan ? { photoScanId: scan.scanId } : { contaminationPct: Number(pct) }),
      });
      log(`Lot …${r.lot.lot_code.split('-').at(-1)} in ${wardCode}: ${BAND_LABEL[r.lot.band]}, ${fmtNum(r.credit.credit_value)} credits → credit #${r.credit.id} in escrow. `
        + `Simulated payout ₹${r.payout.amount_inr.toFixed(2)} to ${r.payout.collector_ref}.`, 'ok');
      if (receipt !== 'later') {
        const kg = receipt === 'short' ? Math.round(r.lot.weight_kg * SHORT_FACTOR * 100) / 100 : r.lot.weight_kg;
        try {
          log(...receiptLog(r.lot.lot_code, await api.mrfReceipt(r.lot.id, { receivedKg: kg, receivedAt: simNow })));
        } catch (e) {
          log(`Credit issued, but the simulated MRF receipt failed: ${e.message}. Record it on the Credits page.`, 'error');
        }
      }
      setIssued(r);
      setPhase('issued');
      onIssued();
    } catch (e) {
      setIssueError(e.message);
    } finally {
      setIssuing(false);
    }
  }

  function next() {
    retake();
  }

  const band = quote?.classification.band;
  const scanning = phase === 'scanning';
  const streams = p?.photoScan?.streams ?? ['plastic'];

  return (
    <div className="page-scan">
      <header className="page-head">
        <div>
          <h1>Scan a lot</h1>
          <p className="lede">Photograph the lot. The scan counts what doesn’t belong and prices the credit.</p>
        </div>
      </header>

      {pastLogs && (
        <p className="warning" role="alert">
          Time was fast-forwarded past the synthetic ward logs, so new lots can’t be audited. Reset the demo data before scanning more.
        </p>
      )}

      <div className="scan-grid">
        <section className="scan-left">
          <div className="segmented" role="radiogroup" aria-label="What this lot should be">
            <span className="segmented-label">Declared as</span>
            {streams.map((s) => (
              <button key={s} role="radio" aria-checked={stream === s} className={stream === s ? 'on' : ''}
                onClick={() => setStream(s)} disabled={scanning}>
                {STREAM_NAME[s] ?? s}
              </button>
            ))}
          </div>

          <Viewfinder still={still} scanning={scanning} disabled={scanning || appBusy} uploadOff={uploadOff}
            onImage={onImage} onRetake={retake}>
            {scan && phase !== 'scanning' && (
              <div className="vf-result">
                <span className={`chip tone-${band === 'heavily_contaminated' ? 'heavy' : band}`}>{band ? BAND_LABEL[band] : '…'}</span>
                <span className="mono">{scan.itemsOutsideStream} of {scan.itemsCounted} items off-stream</span>
              </div>
            )}
          </Viewfinder>

          {samples.length > 0 && (
            <div className="samples">
              <span className="label">No lot handy? Try an illustrated sample</span>
              <div className="sample-row">
                {samples.map((s) => (
                  <button key={s.id} className="sample" onClick={() => onSample(s)} disabled={scanning || appBusy}>
                    <img src={s.image} alt="" />
                    <span>{s.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="scan-right" aria-live="polite" ref={rightRef}>
          {phase === 'ready' && (
            <div className="panel panel-intro">
              <ol className="steps">
                <li><span className="step-n">1</span><div><strong>Take a photo</strong><span>Camera, upload or a sample</span></div></li>
                <li><span className="step-n">2</span><div><strong>Items are counted</strong><span>Off-stream share sets the band</span></div></li>
                <li><span className="step-n">3</span><div><strong>Issue the credit</strong><span>It waits in escrow until audited</span></div></li>
              </ol>
              {scanError && (
                <div className="panel-error" role="alert">
                  <strong>That photo didn’t scan</strong>
                  <span>{scanError}</span>
                  <span className="muted">Try again, or use a sample lot.</span>
                </div>
              )}
              <button className="link" onClick={byHand}><SlidersHorizontal size={16} /> No photo? Set the estimate by hand</button>
            </div>
          )}

          {phase === 'scanning' && (
            <div className="panel panel-scanning">
              <div className="spinner" aria-hidden="true" />
              <strong>Counting items</strong>
              <span className="muted">Reading the photo · <Elapsed /></span>
            </div>
          )}

          {phase === 'estimate' && cut && (
            <div className="ticket">
              <div className="ticket-head">
                <span className="label">{scan ? `Photo scan #${scan.scanId}` : 'Estimate set by hand'}</span>
                <span className="tag">
                  {scan ? (scan.source === 'demo_sample' ? 'Illustrated sample' : 'Vision model') : 'Simulated'}
                  <Info>{scan ? `${scan.sourceLabel}. ${scan.method}.` : p.bandingSource}</Info>
                </span>
              </div>

              <div className="ticket-figure">
                <span className="big mono">{fmtNum(Number(pct), 1)}<small>%</small></span>
                <div>
                  <span className={`chip large tone-${band === 'heavily_contaminated' ? 'heavy' : band}`}>{band ? BAND_LABEL[band] : '…'}</span>
                  <span className="fine">contamination{scan ? ', by item count' : ', by weight'}</span>
                </div>
              </div>

              <BandMeter pct={Number(pct)} cut={cut} onChange={slide} />
              <p className="fine">
                Drag to adjust · bands are placeholders <Info>{`${cut.label}. Clean < ${cut.cleanBelowPct}%, mixed ${cut.cleanBelowPct}–${cut.heavyFromPct}%, heavily contaminated ≥ ${cut.heavyFromPct}%.`}</Info>
              </p>

              {scan && (
                <ul className="tally">
                  {scan.items.map((it, i) => (
                    <li key={i} className={it.inStream ? 'in' : 'out'}>
                      {it.inStream ? <Check size={16} aria-label="in stream" /> : <X size={16} aria-label="off stream" />}
                      <span className="mono tally-n">{it.count}</span>
                      <span>{it.label}</span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="perforation" aria-hidden="true" />

              <div className="lot-form">
                <label className="field">
                  <span className="label">Ward</span>
                  <select value={wardCode ?? ''} onChange={(e) => setWardCode(e.target.value)}>
                    {wards.map((w) => <option key={w.ward_code} value={w.ward_code}>{w.ward_code} · {w.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="label">Weight, kg</span>
                  <input type="number" min="0.01" step="0.01" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
                </label>
                <label className="field">
                  <span className="label">SWM 2026 stream <Info>{p.swmStreams?.label}</Info></span>
                  <select value={swmStream} onChange={(e) => setSwmStream(e.target.value)}>
                    {Object.entries(p.swmStreams?.values ?? { dry: 'Dry waste' }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="label">Picker ID <Info>{`${p.pickerId?.label}. The simulated payout goes to it.`}</Info></span>
                  <input type="text" className="mono" value={pickerId} maxLength={32} spellCheck={false}
                    onChange={(e) => setPickerId(e.target.value.toUpperCase())} placeholder="optional" />
                </label>
                <div className="field field-wide">
                  <span className="label">MRF receipt <Info>{`${p.mrfReceipt?.label}. More than ${p.mrfReceipt?.tolerancePct}% short (${p.mrfReceipt?.toleranceLabel}) holds this lot's credit.`}</Info></span>
                  <div className="segmented small" role="radiogroup" aria-label="Simulated MRF receipt">
                    {Object.entries(RECEIPT).map(([k, v]) => (
                      <button key={k} role="radio" aria-checked={receipt === k} className={receipt === k ? 'on' : ''} onClick={() => setReceipt(k)}>{v}</button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="ticket-total">
                <div>
                  <span className="label">Credit</span>
                  <span className="total mono">{quote ? fmtNum(quote.price.creditValue) : '—'}</span>
                  <span className="fine">
                    {quote ? `${fmtNum(quote.price.weightKg)} kg × ${quote.price.qualityFactor.toFixed(1)}` : ''} · {p.creditUnit.value}
                    {' '}<Info>{`${p.qualityFactors.label}. Unit: ${p.creditUnit.label}.`}</Info>
                  </span>
                </div>
                <button className="primary large" onClick={issue} disabled={issuing || appBusy || !quote || !wardCode}>
                  {issuing ? 'Issuing…' : 'Issue credit'}
                </button>
              </div>
              {issueError && <p className="error">{issueError}</p>}
            </div>
          )}

          {phase === 'issued' && issued && (
            <div className="ticket ticket-done">
              <div className="ticket-head">
                <span className="label">Credit #{issued.credit.id} · lot …{issued.lot.lot_code.split('-').at(-1)}</span>
                <span className="chip tone-pending">In escrow</span>
              </div>
              <div className="ticket-figure">
                <span className="big mono">{fmtNum(issued.credit.credit_value)}</span>
                <div>
                  <span className={`chip large tone-${issued.lot.band === 'heavily_contaminated' ? 'heavy' : issued.lot.band}`}>{BAND_LABEL[issued.lot.band]}</span>
                  <span className="fine">credits · {issued.lot.ward_code ?? wardCode}</span>
                </div>
              </div>
              <div className="perforation" aria-hidden="true" />
              <div className="payout">
                <div className="payout-head">
                  <span className="label">Earn-as-you-Sort</span>
                  <span className="tag">Simulated <Info>{`${p.stubPayoutRate.label} (₹${p.stubPayoutRate.value.toFixed(2)} per credit). ${p.payoutSplit?.label ?? ''}`}</Info></span>
                </div>
                <div className="payout-total"><span className="mono">₹{issued.payout.amount_inr.toFixed(2)}</span> to {issued.payout.collector_ref}</div>
                {issued.payout.shares?.length > 0 && (
                  <dl className="split">
                    <div><dt>Flat</dt><dd className="mono">₹{shareInr(issued, 'flat').toFixed(2)}</dd></div>
                    <div><dt>Picker premium</dt><dd className="mono">₹{shareInr(issued, 'picker_premium').toFixed(2)}</dd></div>
                    <div><dt>Generator premium</dt><dd className="mono">₹{shareInr(issued, 'generator_premium').toFixed(2)}</dd></div>
                    <div><dt>Platform</dt><dd className="mono">₹{shareInr(issued, 'platform_premium').toFixed(2)}</dd></div>
                  </dl>
                )}
              </div>
              <div className="ticket-actions">
                <button className="primary large" onClick={next}>Scan next lot</button>
                <a className="button" href={`/lot/${issued.lot.lot_code}`} target="_blank" rel="noreferrer"><Printer size={16} /> QR label</a>
                <Link to="/credits" className="button">Ledger <ArrowRight size={16} /></Link>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
