import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../api.js';
import { BAND_LABEL, CHECK_LABEL, STATE_LABEL, fmtDemo, fmtDemoDate, fmtNum } from '../format.js';

// What a lot's QR label points to (decisions.md D39): /lot/<lot code>. The page shows the printable
// label and the lot's current record. The label is a pointer to that record, not a custody trail,
// seal or certificate (SPEC "Out of scope"), and every lot here is synthetic (D5).

const STREAM_SHORT = { wet: 'Wet', dry: 'Dry', sanitary: 'Sanitary', special_care: 'Special care' };

// Accepts a bare code or anything containing one (a pasted label URL).
export function extractLotCode(text) {
  const m = String(text ?? '').toUpperCase().match(/LOT-[A-Z0-9-]+/);
  return m ? m[0].replace(/-+$/, '') : null;
}

function codeFromPath() {
  const part = window.location.pathname.replace(/^\/lot\/?/, '');
  return part ? extractLotCode(decodeURIComponent(part)) : null;
}

function Lookup({ initial }) {
  const [text, setText] = useState(initial ?? '');
  const [error, setError] = useState(null);
  function go(e) {
    e.preventDefault();
    const code = extractLotCode(text);
    if (!code) { setError('Type a lot code (LOT-…) or paste the label URL.'); return; }
    window.location.assign(`/lot/${code}`);
  }
  return (
    <form className="lookup no-print" onSubmit={go}>
      <label>
        Look up a lot by its label
        <input type="text" className="mono" value={text} onChange={(e) => { setText(e.target.value); setError(null); }}
          placeholder="LOT-SYN-W27-… or the label URL" spellCheck={false} autoFocus={!initial} />
      </label>
      <button className="primary" type="submit">Open lot</button>
      {error && <span className="error">{error}</span>}
    </form>
  );
}

function Label({ lot, url, note }) {
  const [qr, setQr] = useState(null);
  useEffect(() => {
    let stale = false;
    // Medium error correction; drawn locally (no network), so the label works offline (D30).
    QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 })
      .then((svg) => { if (!stale) setQr(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`); })
      .catch(() => { if (!stale) setQr(null); });
    return () => { stale = true; };
  }, [url]);

  return (
    <article className="lot-label" aria-label={`QR label for ${lot.lot_code}`}>
      <div className="lot-label-qr">{qr ? <img src={qr} alt={`QR code for ${url}`} /> : <span className="muted">QR…</span>}</div>
      <div className="lot-label-body">
        <div className="lot-label-code mono">{lot.lot_code}</div>
        <dl>
          <dt>Ward</dt><dd>{lot.ward_code}</dd>
          <dt>SWM stream</dt><dd>{STREAM_SHORT[lot.swm_stream] ?? lot.swm_stream}</dd>
          <dt>Picker ID</dt><dd className="mono">{lot.picker_id ?? '—'}</dd>
          <dt>Declared</dt><dd className="mono">{fmtNum(lot.weight_kg)} kg</dd>
          <dt>Band</dt><dd>{BAND_LABEL[lot.band]} (placeholder rule)</dd>
          <dt>Scanned</dt><dd>{fmtDemoDate(lot.scanned_at)} (simulated date)</dd>
        </dl>
        <p className="lot-label-note">Synthetic demo lot · {note}</p>
      </div>
    </article>
  );
}

function Status({ lot }) {
  const r = lot.mrf_receipt;
  return (
    <section className="card lot-status no-print">
      <header className="card-head"><h2>Current record</h2></header>
      <dl className="lot-facts">
        <dt>Credit</dt>
        <dd>
          #{lot.credit_id} · <span className="mono">{fmtNum(lot.credit_value)}</span> credits ·{' '}
          <span className={`state state-${lot.state}`}>{STATE_LABEL[lot.state]}</span>
          {lot.held && <span className="state state-held">Held · flag #{lot.holding_flag_ids.join(', #')}</span>}
        </dd>
        {lot.held && (
          <>
            <dt>Held by</dt>
            <dd>{lot.holding_flags.map((f) => `#${f.id} ${CHECK_LABEL[f.check_type] ?? f.check_type}${f.lot_level ? ' (this lot only)' : ' (ward and date)'}`).join('; ')}</dd>
          </>
        )}
        {lot.state === 'clawed_back' && <><dt>Clawed back</dt><dd>flag #{lot.clawback_flag_id}</dd></>}
        <dt>Matures</dt><dd>{fmtDemoDate(lot.matures_at)} (simulated date)</dd>
        <dt>MRF receipt</dt>
        <dd>
          {r ? <>{fmtNum(r.received_kg)} of {fmtNum(r.declared_kg)} kg {r.within_tolerance ? 'received, within tolerance' : `received, ${fmtNum(r.shortfall_pct)}% short`} (simulated)</>
            : 'not recorded yet (simulated receipt; a credit needs one to become tradable)'}
        </dd>
        <dt>Contamination</dt>
        <dd>{fmtNum(lot.contamination_pct, 1)}% estimate · {lot.photo_scan_source === 'vision_llm' ? `photo scan #${lot.photo_scan_id} (vision model)`
          : lot.photo_scan_source === 'demo_sample' ? `photo scan #${lot.photo_scan_id} (illustrated sample)` : 'slider estimate'}</dd>
        <dt>Payout to</dt><dd><span className="mono">{lot.collector_ref}</span> (simulated, no money moves)</dd>
        <dt>Scanned at</dt><dd>{fmtDemo(lot.scanned_at)} (simulated date)</dd>
      </dl>
    </section>
  );
}

export default function LotPage() {
  const code = codeFromPath();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!code) return;
    document.title = `${code} · Chhanni`;
    api.lotByCode(code).then(setData).catch((e) => setError(e.message));
  }, [code]);

  const url = code ? `${window.location.origin}/lot/${code}` : null;

  return (
    <div className="page lot-page">
      <header className="top no-print">
        <div>
          <h1>Lot label</h1>
          <p className="subtitle">What a lot's QR label points to · <a href="/">Back to the dashboard</a></p>
        </div>
      </header>
      <div className="banner no-print" role="note">
        {data?.dataNotice ?? 'SYNTHETIC DATA: all wards, logs and lots are synthetic. No live MCD data.'}
      </div>

      <Lookup initial={code} />

      {!code && <p className="muted no-print">Open a lot from the escrow ledger, or type its code above.</p>}
      {error && <p className="banner banner-error no-print" role="alert">{error}</p>}
      {code && !data && !error && <p className="muted no-print">Loading {code}…</p>}

      {data && (
        <div className="lot-layout">
          <section className="card lot-label-card">
            <header className="card-head no-print">
              <h2>Printable label</h2>
              <button className="primary" onClick={() => window.print()}>Print label</button>
            </header>
            <Label lot={data.lot} url={url} note={data.label} />
            <p className="fine no-print">
              The QR code holds this page's address, <span className="mono">{url}</span>. It opens wherever this dashboard is
              reachable; on stage that is this laptop only. Scanning it shows the lot's record; it proves nothing about where
              the material went.
            </p>
          </section>
          <Status lot={data.lot} />
        </div>
      )}
    </div>
  );
}
