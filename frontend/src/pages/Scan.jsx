import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Camera, Check, ImageUp, Printer, SlidersHorizontal, Upload, X } from 'lucide-react';
import { api } from '../api.js';
import { BAND_LABEL, SPOT_HEAVY_PCT, fmtNum, receiptLog, spotCheckLog } from '../format.js';
import { Link } from '../router.jsx';
import Viewfinder, { fileToJpeg } from '../components/Viewfinder.jsx';
import Info from '../components/Info.jsx';
import PageHead from '../components/PageHead.jsx';

// Beat 1 as an office review queue (decisions.md D7, D24, D41, D42): ward photos are uploaded in
// bulk, each is scanned in turn through the existing photo path, and the auditor reviews and issues
// credits one by one. The camera stays as a second way in, for wards sending photos.
const RECEIPT = { match: 'Matches', short: '20% short', later: 'Later' };
const SHORT_FACTOR = 0.8; // demo choice for the "short" case, not a measured figure
// Simulated spot check if the lot is drawn (D47). 'heavy' = the inspector finds 40%, a demo choice.
const SPOT = { agree: 'Agrees', heavy: 'Heavy (40%)', later: 'Later' };
const STREAM_NAME = { plastic: 'Plastic', paper: 'Paper', metal: 'Metal', glass: 'Glass' };
const STATUS = { waiting: 'Waiting', scanning: 'Scanning…', done: 'Scanned', error: 'Failed', issued: 'Credit issued' };
const BAND_TONE = { clean: 'clean', mixed: 'mixed', heavily_contaminated: 'heavy' };
const Z90 = 1.645;

const shareInr = (r, role) => r.payout.shares?.find((x) => x.role === role)?.amount_inr ?? 0;

// Wilson 90% interval for the off-stream share, treating the visible items as a random sample of
// the lot (D42). Real error is larger: a clustered pile hides items, and the model can miscount.
export function shareRange(k, n) {
  if (!n) return null;
  const p = k / n;
  const d = 1 + (Z90 * Z90) / n;
  const centre = (p + (Z90 * Z90) / (2 * n)) / d;
  const half = (Z90 * Math.sqrt((p * (1 - p)) / n + (Z90 * Z90) / (4 * n * n))) / d;
  return { lo: Math.max(0, centre - half) * 100, hi: Math.min(1, centre + half) * 100 };
}

// The API's 503 names environment variables, which mean nothing to an office operator on stage.
// Show what to do instead; the exact server message stays one tap away.
function plainError(message = '') {
  if (/API_KEY|credentials|auth login/i.test(message)) {
    return 'Photo scanning is not set up on this server. Use a sample, or set the estimate by hand.';
  }
  if (/PHOTO_UPLOAD/.test(message)) return 'Photo scanning is off on this machine (offline mode). Use a sample, or set the estimate by hand.';
  return message;
}

function bandOf(pct, cut) {
  return pct < cut.cleanBelowPct ? 'clean' : pct < cut.heavyFromPct ? 'mixed' : 'heavily_contaminated';
}

function Elapsed() {
  const [s, setS] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setS((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return <span>{s} s</span>;
}

function BandMeter({ pct, cut, range, onChange }) {
  const tone = BAND_TONE[bandOf(pct, cut)];
  return (
    <div className="meter">
      <div className="meter-track" aria-hidden="true">
        <div className="seg tone-clean" style={{ width: `${cut.cleanBelowPct}%` }} />
        <div className="seg tone-mixed" style={{ width: `${cut.heavyFromPct - cut.cleanBelowPct}%` }} />
        <div className="seg tone-heavy" style={{ width: `${100 - cut.heavyFromPct}%` }} />
        {range && <div className="meter-range" style={{ left: `${range.lo}%`, width: `${range.hi - range.lo}%` }} />}
        <div className={`meter-pin tone-${tone}`} style={{ left: `${Math.min(100, Math.max(0, pct))}%` }} />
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

let nextId = 1;

export default function Scan({ meta, wards, defaultWard, simNow, busy: appBusy, log, onIssued, pastLogs }) {
  const p = meta?.placeholders;
  const cut = p?.bandCutoffsPct;
  const uploadOff = meta?.photoUpload?.enabled === false;
  const streams = p?.photoScan?.streams ?? ['plastic'];

  const [mode, setMode] = useState('upload'); // upload | camera
  const [stream, setStream] = useState('plastic');
  const [batchWard, setBatchWard] = useState(defaultWard);
  const [queue, setQueue] = useState([]);
  const [selected, setSelected] = useState(null); // queue item id, 'manual', or null
  const [samples, setSamples] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [readError, setReadError] = useState(null);

  // Ticket fields: per item where they differ by lot (ward, weight, estimate), shared otherwise.
  const [manual, setManual] = useState({ wardCode: defaultWard, weightKg: 250, pct: 5 });
  const [swmStream, setSwmStream] = useState('dry');
  const [pickerId, setPickerId] = useState('SYN-WP-0001');
  const [receipt, setReceipt] = useState('match');
  const [spot, setSpot] = useState('agree');
  // Set when the API refused the lot as a likely duplicate (D46): the lot code it matched.
  const [duplicateOf, setDuplicateOf] = useState(null);
  const [quote, setQuote] = useState(null);
  const [issuing, setIssuing] = useState(false);
  const [issueError, setIssueError] = useState(null);
  const fileRef = useRef(null);
  const rightRef = useRef(null);

  useEffect(() => { api.scanSamples().then((r) => setSamples(r.samples)).catch(() => {}); }, []);
  useEffect(() => {
    if (!defaultWard) return;
    setBatchWard((w) => w ?? defaultWard);
    setManual((m) => (m.wardCode ? m : { ...m, wardCode: defaultWard }));
  }, [defaultWard]);

  const patch = (id, change) => setQueue((q) => q.map((it) => (it.id === id ? { ...it, ...change } : it)));
  const item = selected === 'manual' ? null : queue.find((it) => it.id === selected) ?? null;
  // What the ticket edits: the selected photo, or the hand-set estimate.
  const lot = selected === 'manual' ? manual : item;
  const editLot = (change) => (selected === 'manual' ? setManual((m) => ({ ...m, ...change })) : patch(item.id, change));

  // Scan the queue one photo at a time (keeps within the vision model's rate limits, D31).
  const scanningNow = queue.some((it) => it.status === 'scanning');
  const inFlight = useRef(null);
  useEffect(() => {
    if (scanningNow || inFlight.current) return;
    const next = queue.find((it) => it.status === 'waiting');
    if (!next) return;
    inFlight.current = next.id;
    patch(next.id, { status: 'scanning' });
    const call = next.sampleId
      ? api.scanSample(next.sampleId)
      : api.scanPhoto({ imageBase64: next.imageBase64, mediaType: 'image/jpeg', stream: next.stream });
    call.then((r) => {
      patch(next.id, { status: 'done', scan: r, pct: r.contaminationPct });
      setSelected((s) => s ?? next.id);
      const via = r.source === 'demo_sample' ? 'illustrated sample' : `${r.model}${r.cached ? ', saved answer' : ''}`;
      log(`${next.name}: ${r.itemsOutsideStream} of ${r.itemsCounted} visible items outside ${r.stream} → about ${fmtNum(r.contaminationPct, 0)}% (${via}).`);
    }).catch((e) => {
      patch(next.id, { status: 'error', error: e.message });
      log(`${next.name} didn’t scan. ${plainError(e.message)}`, 'error');
    }).finally(() => { inFlight.current = null; });
  }, [queue, scanningNow]); // eslint-disable-line react-hooks/exhaustive-deps

  function enqueue(entries) {
    const added = entries.map((e) => ({
      id: nextId++, status: 'waiting', stream, wardCode: batchWard ?? defaultWard, weightKg: 250, scan: null, pct: null, ...e,
    }));
    setQueue((q) => [...q, ...added]);
    if (added.length === 1) setSelected(added[0].id);
  }

  async function addFiles(fileList) {
    const files = [...fileList].filter((f) => f.type.startsWith('image/'));
    if (!files.length) { setReadError('Those files are not images. Use JPG or PNG photos.'); return; }
    setReadError(null);
    const entries = [];
    for (const f of files) {
      try {
        const img = await fileToJpeg(f);
        entries.push({ name: f.name, previewUrl: img.previewUrl, imageBase64: img.imageBase64 });
      } catch {
        setReadError(`Could not read ${f.name}.`);
      }
    }
    if (entries.length) enqueue(entries);
  }

  const onPick = (e) => { addFiles(e.target.files); e.target.value = ''; };
  const onDrop = (e) => { e.preventDefault(); setDragging(false); if (!uploadOff) addFiles(e.dataTransfer.files); };
  const onSample = (s) => enqueue([{ name: s.title, previewUrl: s.image, sampleId: s.id, stream: s.stream }]);
  const onCamera = (img) => enqueue([{
    name: `Camera photo ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`,
    previewUrl: img.previewUrl, imageBase64: img.imageBase64,
  }]);
  const retry = (it) => patch(it.id, { status: 'waiting', error: null });
  const remove = (it) => { setQueue((q) => q.filter((x) => x.id !== it.id)); if (selected === it.id) setSelected(null); };

  // Single-column layouts: bring the ticket into view when the selection changes.
  useEffect(() => {
    if (!selected || window.innerWidth > 1180) return;
    rightRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [selected]);

  const pct = lot ? Number(lot.pct ?? 0) : null;
  const ready = Boolean(lot && (selected === 'manual' || item?.status === 'done'));
  useEffect(() => {
    if (!ready) { setQuote(null); return undefined; }
    let stale = false;
    const t = setTimeout(() => {
      api.quote({ weightKg: Number(lot.weightKg), contaminationPct: pct })
        .then((q) => { if (!stale) { setQuote(q); setIssueError(null); } })
        .catch((e) => { if (!stale) { setQuote(null); setIssueError(e.message); } });
    }, 80);
    return () => { stale = true; clearTimeout(t); };
  }, [ready, lot?.weightKg, pct]); // eslint-disable-line react-hooks/exhaustive-deps

  // Moving the marker makes the estimate the auditor's own, not the photo's (D24).
  const handSet = Boolean(item?.scan && Number(item.pct) !== Number(item.scan.contaminationPct));

  async function issue({ confirmDuplicate = false } = {}) {
    setIssuing(true);
    setIssueError(null);
    setDuplicateOf(null);
    try {
      const usePhoto = item && !handSet;
      const r = await api.submitLot({
        wardCode: lot.wardCode, weightKg: Number(lot.weightKg), scannedAt: simNow, swmStream,
        ...(confirmDuplicate ? { confirmDuplicate: true } : {}),
        ...(pickerId.trim() ? { pickerId: pickerId.trim() } : {}),
        ...(usePhoto ? { photoScanId: item.scan.scanId } : { contaminationPct: pct }),
      });
      log(`Lot …${r.lot.lot_code.split('-').at(-1)} in ${lot.wardCode}: ${BAND_LABEL[r.lot.band]}, ${fmtNum(r.credit.credit_value)} credits → credit #${r.credit.id} in escrow. `
        + `Simulated payout ₹${r.payout.amount_inr.toFixed(2)} to ${r.payout.collector_ref}.`, 'ok');
      if (receipt !== 'later') {
        const kg = receipt === 'short' ? Math.round(r.lot.weight_kg * SHORT_FACTOR * 100) / 100 : r.lot.weight_kg;
        try {
          log(...receiptLog(r.lot.lot_code, await api.mrfReceipt(r.lot.id, { receivedKg: kg, receivedAt: simNow })));
        } catch (e) {
          log(`Credit issued, but the simulated MRF receipt failed: ${e.message}. Record it on the Credits page.`, 'error');
        }
      }
      if (r.lot.spot_check_selected) {
        const code = `…${r.lot.lot_code.split('-').at(-1)}`;
        if (spot === 'later') {
          log(`Lot ${code} was drawn at random for a spot check; record it on the Credits page before the credit can trade.`, 'warn');
        } else {
          const pctFound = spot === 'heavy' ? SPOT_HEAVY_PCT : r.lot.contamination_pct;
          try {
            log(`Lot ${code} was drawn at random for a spot check.`, 'warn');
            log(...spotCheckLog(r.lot.lot_code, await api.spotCheck(r.lot.id, { contaminationPct: pctFound, checkedAt: simNow })));
          } catch (e) {
            log(`Lot drawn for a spot check, but the simulated check was not recorded: ${e.message}. Record it on the Credits page.`, 'error');
          }
        }
      }
      if (selected === 'manual') setManual((m) => ({ ...m, issued: r }));
      else patch(item.id, { status: 'issued', issued: r, imageBase64: null });
      onIssued();
    } catch (e) {
      setIssueError(e.message);
      if (e.duplicateOf) setDuplicateOf(e.duplicateOf);
    } finally {
      setIssuing(false);
    }
  }

  const nextToReview = queue.find((it) => it.status === 'done' && it.id !== selected);
  const issued = lot?.issued;
  const band = quote?.classification.band;
  const range = item?.scan && !handSet ? shareRange(item.scan.itemsOutsideStream, item.scan.itemsCounted) : null;
  const rangeBands = range && cut ? [...new Set([bandOf(range.lo, cut), bandOf(range.hi, cut)])] : [];
  const counts = queue.reduce((a, it) => ({ ...a, [it.status]: (a[it.status] ?? 0) + 1 }), {});
  const pending = (counts.waiting ?? 0) + (counts.scanning ?? 0);

  return (
    <div className="page-scan">
      <PageHead step={1} where="MCD ward office, lots as handed over" title="Review lot photos"
        lede="Upload the photos wards send in. Each gets a spot-check estimate to review before a credit is issued."
        tags={p?.photoScan?.spotCheck && <span className="tag">Spot check, not a measurement <Info>{p.photoScan.spotCheck}</Info></span>} />

      {pastLogs && (
        <p className="warning" role="alert">
          Time was fast-forwarded past the synthetic ward logs, so new lots can’t be audited. Reset the demo data before issuing more.
        </p>
      )}

      <div className="scan-grid">
        <section className="scan-left">
          <div className="scan-tools">
            <div className="segmented" role="tablist" aria-label="Photo source">
              <button role="tab" aria-selected={mode === 'upload'} className={mode === 'upload' ? 'on' : ''} onClick={() => setMode('upload')}>
                <Upload size={16} /> Upload photos
              </button>
              <button role="tab" aria-selected={mode === 'camera'} className={mode === 'camera' ? 'on' : ''} onClick={() => setMode('camera')}>
                <Camera size={16} /> Camera
              </button>
            </div>
            <label className="inline-field">
              <span className="label">Ward</span>
              <select value={batchWard ?? ''} onChange={(e) => setBatchWard(e.target.value)}>
                {wards.map((w) => <option key={w.ward_code} value={w.ward_code}>{w.ward_code}</option>)}
              </select>
            </label>
            <label className="inline-field">
              <span className="label">Declared as</span>
              <select value={stream} onChange={(e) => setStream(e.target.value)}>
                {streams.map((s) => <option key={s} value={s}>{STREAM_NAME[s] ?? s}</option>)}
              </select>
            </label>
          </div>

          {mode === 'upload' ? (
            <div className={`dropzone ${dragging ? 'over' : ''} ${uploadOff ? 'off' : ''}`}
              onDragOver={(e) => { e.preventDefault(); if (!uploadOff) setDragging(true); }}
              onDragLeave={() => setDragging(false)} onDrop={onDrop}>
              <ImageUp size={32} className="dropzone-icon" aria-hidden="true" />
              {uploadOff ? (
                <>
                  <strong>Offline mode</strong>
                  <span className="muted">Photo scans need the network here. Try the samples below.</span>
                </>
              ) : (
                <>
                  <strong>Drop ward photos here</strong>
                  <span className="muted">As many as you like. Each is tagged with the ward and stream above.</span>
                  <button className="primary large" onClick={() => fileRef.current?.click()}>Choose photos</button>
                </>
              )}
              <input ref={fileRef} type="file" accept="image/*" multiple onChange={onPick} hidden />
            </div>
          ) : (
            <Viewfinder still={null} scanning={false} disabled={appBusy} uploadOff={uploadOff} onImage={onCamera} onRetake={() => {}} />
          )}
          {readError && <p className="error">{readError}</p>}

          {queue.length > 0 && (
            <div className="queue">
              <div className="queue-head">
                <span className="label">Queue</span>
                <span className="fine">
                  {queue.length} photo{queue.length === 1 ? '' : 's'}
                  {counts.done ? ` · ${counts.done} to review` : ''}{counts.issued ? ` · ${counts.issued} issued` : ''}
                  {pending ? ` · ${pending} scanning` : ''}{counts.error ? ` · ${counts.error} failed` : ''}
                </span>
              </div>
              <ul className="queue-list">
                {queue.map((it) => (
                  <li key={it.id} className={`q-item ${selected === it.id ? 'on' : ''}`}>
                    <button className="q-main" onClick={() => setSelected(it.id)} aria-current={selected === it.id}>
                      <img src={it.previewUrl} alt="" />
                      <span className="q-text">
                        <span className="q-name">{it.name}</span>
                        <span className="fine">{it.wardCode} · {STREAM_NAME[it.stream] ?? it.stream}{it.sampleId ? ' · illustration' : ''}{it.status === 'issued' ? ' · credit issued' : ''}</span>
                      </span>
                      {(it.status === 'done' || it.status === 'issued') && cut
                        ? <span className={`chip tone-${BAND_TONE[bandOf(Number(it.pct), cut)]}`}>~{fmtNum(Number(it.pct), 0)}%</span>
                        : <span className={`chip ${it.status === 'error' ? 'tone-heavy' : ''}`}>{STATUS[it.status]}</span>}
                    </button>
                    {it.status === 'error' && <button className="small" onClick={() => retry(it)}>Retry</button>}
                    {it.status !== 'scanning' && it.status !== 'issued' && (
                      <button className="icon-btn" onClick={() => remove(it)} aria-label={`Remove ${it.name}`}><X size={16} /></button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {samples.length > 0 && (
            <div className="samples">
              <span className="label">No photos handy? Add an illustrated sample</span>
              <div className="sample-row">
                {samples.map((s) => (
                  <button key={s.id} className="sample" onClick={() => onSample(s)} disabled={appBusy}>
                    <img src={s.image} alt="" />
                    <span className="sample-text">
                      <span>{s.title}</span>
                      <span className="fine">Illustration, not a photo</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="scan-right" aria-live="polite" ref={rightRef}>
          {!lot && (
            <div className="panel panel-intro">
              <ol className="steps">
                <li><span className="step-n">1</span><div><strong>Upload ward photos</strong><span>Many at once, or use the camera</span></div></li>
                <li><span className="step-n">2</span><div><strong>Each gets an estimate</strong><span>From the items visible in the photo</span></div></li>
                <li><span className="step-n">3</span><div><strong>Review and issue</strong><span>Credits wait in escrow until audited</span></div></li>
              </ol>
              <button className="link" onClick={() => setSelected('manual')}><SlidersHorizontal size={16} /> No photo? Set the estimate by hand</button>
            </div>
          )}

          {item && (item.status === 'waiting' || item.status === 'scanning') && (
            <div className="panel panel-scanning">
              <img className="panel-thumb" src={item.previewUrl} alt="" />
              <div className="spinner" aria-hidden="true" />
              <strong>{item.status === 'scanning' ? 'Reading the photo' : 'Waiting in the queue'}</strong>
              {item.status === 'scanning' && <span className="muted"><Elapsed /></span>}
            </div>
          )}

          {item && item.status === 'error' && (
            <div className="panel panel-intro">
              <img className="panel-thumb" src={item.previewUrl} alt="" />
              <div className="panel-error" role="alert">
                <strong>This photo didn’t scan</strong>
                <span>{plainError(item.error)} <Info>{item.error}</Info></span>
              </div>
              <div className="row-actions">
                <button onClick={() => retry(item)}>Retry</button>
                <button className="link" onClick={() => setSelected('manual')}><SlidersHorizontal size={16} /> Set the estimate by hand</button>
              </div>
            </div>
          )}

          {ready && !issued && cut && (
            <div className="ticket">
              <div className="ticket-head">
                <span className="label">{item ? item.name : 'Estimate set by hand'}</span>
                <span className="tag">
                  {item && !handSet ? (item.scan.source === 'demo_sample' ? 'Illustrated sample' : 'Vision model') : 'Simulated'}
                  <Info>{item && !handSet ? `${item.scan.sourceLabel}. ${item.scan.method}.` : p.bandingSource}</Info>
                </span>
              </div>

              {item && <img className="ticket-photo" src={item.previewUrl} alt={`Photo ${item.name}`} />}

              <div className="ticket-figure">
                <span className="big mono">{range && <small className="approx">~</small>}{fmtNum(pct, range ? 0 : 1)}<small>%</small></span>
                <div>
                  <span className={`chip large tone-${BAND_TONE[band] ?? ''}`}>{band ? BAND_LABEL[band] : '…'}</span>
                  <span className="fine">
                    {range ? `likely ${fmtNum(range.lo, 0)}–${fmtNum(range.hi, 0)}% off-stream` : handSet ? 'set by hand' : 'contamination, by weight'}
                    {range && <> <Info>{`A photo shows only the items on top of a pile, so this is a sampled estimate, not a count of every item. The range is a 90% interval if the ${item.scan.itemsCounted} visible items were a fair sample of the lot; the real error is wider, because a clustered pile hides items and the model can miscount.`}</Info></>}
                  </span>
                </div>
              </div>
              {item && !handSet && item.scan.source === 'vision_llm' && (
                <p className="fine">Dense pile or distant shot? Check the photo yourself and set the estimate on the meter.</p>
              )}
              {rangeBands.length > 1 && (
                <p className="range-note">Could be {rangeBands.map((b) => BAND_LABEL[b]).join(' or ')}. Check the photo before issuing.</p>
              )}

              <BandMeter pct={pct} cut={cut} range={range} onChange={(v) => editLot({ pct: v })} />
              <p className="fine">
                {range ? 'Shaded: likely range · ' : ''}Drag to adjust · bands are placeholders <Info>{`${cut.label}. Clean < ${cut.cleanBelowPct}%, mixed ${cut.cleanBelowPct}–${cut.heavyFromPct}%, heavily contaminated ≥ ${cut.heavyFromPct}%.`}</Info>
              </p>

              {item?.scan && (
                <ul className="tally">
                  {item.scan.items.map((it, i) => (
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
                  <select value={lot.wardCode ?? ''} onChange={(e) => editLot({ wardCode: e.target.value })}>
                    {wards.map((w) => <option key={w.ward_code} value={w.ward_code}>{w.ward_code} · {w.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="label">Weight, kg <Info>Typed in for the demo (synthetic), not from a weighbridge</Info></span>
                  <input type="number" min="0.01" step="0.01" value={lot.weightKg} onChange={(e) => editLot({ weightKg: e.target.value })} />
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
                {p.lotSpotCheck && !(item && !handSet) && (
                  <div className="field field-wide">
                    <span className="label">Spot check, if drawn <Info>{`About ${Math.round(p.lotSpotCheck.rate * 100)}% of lots without a photo (${p.lotSpotCheck.rateLabel}) are ${p.lotSpotCheck.drawLabel}. A drawn lot needs its spot check to become tradable; a worse band than declared holds the lot's credit. ${p.lotSpotCheck.label}.`}</Info></span>
                    <div className="segmented small" role="radiogroup" aria-label="Simulated spot check, if drawn">
                      {Object.entries(SPOT).map(([k, v]) => (
                        <button key={k} role="radio" aria-checked={spot === k} className={spot === k ? 'on' : ''} onClick={() => setSpot(k)}>{v}</button>
                      ))}
                    </div>
                  </div>
                )}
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
                <button className="primary large" onClick={() => issue()} disabled={issuing || appBusy || !quote || !lot.wardCode}>
                  {issuing ? 'Issuing…' : 'Issue credit'}
                </button>
              </div>
              {issueError && <p className="error">{issueError}</p>}
              {duplicateOf && (
                <button onClick={() => issue({ confirmDuplicate: true })} disabled={issuing || appBusy}>It's a different lot: issue anyway</button>
              )}
            </div>
          )}

          {lot && issued && (
            <div className="ticket ticket-done">
              <div className="ticket-head">
                <span className="label">Credit #{issued.credit.id} · lot …{issued.lot.lot_code.split('-').at(-1)}</span>
                <span className="chip tone-pending">In escrow</span>
              </div>
              <div className="ticket-figure">
                <span className="big mono">{fmtNum(issued.credit.credit_value)}</span>
                <div>
                  <span className={`chip large tone-${BAND_TONE[issued.lot.band]}`}>{BAND_LABEL[issued.lot.band]}</span>
                  <span className="fine">credits · {lot.wardCode}</span>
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
                {nextToReview ? (
                  <button className="primary large" onClick={() => setSelected(nextToReview.id)}>Next photo <ArrowRight size={18} /></button>
                ) : selected === 'manual' ? (
                  <button className="primary large" onClick={() => setManual((m) => ({ ...m, issued: null }))}>Issue another</button>
                ) : null}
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
