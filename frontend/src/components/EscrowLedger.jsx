import { Fragment, useEffect, useState } from 'react';
import { api } from '../api.js';
import { BAND_LABEL, CHECK_LABEL, SPOT_HEAVY_PCT, STATE_LABEL, fmtDemoDate, fmtNum, fmtSystem } from '../format.js';

function Timeline({ credit }) {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let stale = false;
    api.creditEvents(credit.id)
      .then((r) => { if (!stale) setEvents(r.events); })
      .catch((e) => { if (!stale) setError(e.message); });
    return () => { stale = true; };
  }, [credit.id, credit.state, credit.held]);
  if (error) return <p className="error">{error}</p>;
  if (!events) return <p className="muted">Loading history…</p>;
  return (
    <ol className="timeline">
      {events.map((e) => (
        <Fragment key={e.id}>
        {e.to_state === 'clawed_back' && e.audit_flag_id && (
          <li className="tl tl-held">
            <strong>Held</strong> — audit flag #{e.audit_flag_id} covered this lot, so the credit could not mature or trade while it was inspected
          </li>
        )}
        <li className={`tl tl-${e.to_state}`}>
          <strong>{STATE_LABEL[e.to_state]}</strong> — {e.reason ?? '—'}
          {e.audit_flag_id && <> · flag #{e.audit_flag_id}</>}
          <span className="fine"> (logged {fmtSystem(e.created_at)} system time)</span>
        </li>
        </Fragment>
      ))}
      {credit.held && (
        <li className="tl tl-held">
          <strong>Held</strong> — {credit.holding_flags.map((f) => `#${f.id} ${CHECK_LABEL[f.check_type] ?? f.check_type}${f.lot_level ? ' (this lot only)' : ' (ward and date)'}`).join('; ')}
          {' '}open or under inspection; can't mature or trade until resolved
          <span className="fine"> (since {fmtSystem(credit.held_since)} system time)</span>
        </li>
      )}
    </ol>
  );
}

// Simulated MRF receipt (D33): its result, or buttons to record one; a short receipt's own
// lot-level flag gets its inspect / confirm / clear actions here (it is not in the ward table).
function ReceiptCell({ credit: c, busy, onReceipt, onFlagAction }) {
  const r = c.mrf_receipt;
  const terminal = c.state === 'tradable' || c.state === 'clawed_back';
  if (!r) {
    if (terminal) return <span className="muted">none</span>;
    return (
      <div className="receipt-actions">
        <span className="muted">Awaiting</span>
        <button className="link" onClick={() => onReceipt(c, c.weight_kg)} disabled={busy}>matches</button>
        <button className="link" onClick={() => onReceipt(c, Math.round(c.weight_kg * 80) / 100)} disabled={busy}>20% short</button>
      </div>
    );
  }
  return (
    <div>
      {r.within_tolerance
        ? <span className="ok" title="Simulated receipt">✓ {fmtNum(r.received_kg)} kg</span>
        : <span className="error" title="Simulated receipt">{fmtNum(r.received_kg)} kg · {fmtNum(r.shortfall_pct)}% short</span>}
      <div className="fine">simulated · flag {r.flag_id ? `#${r.flag_id}` : 'none'}</div>
      {r.flag_id && <LotFlagActions credit={c} flagId={r.flag_id} busy={busy} onFlagAction={onFlagAction} />}
    </div>
  );
}

// Lot-level flag actions (a short MRF receipt, D33, or a worse spot check, D47): the flag is not in the ward table.
function LotFlagActions({ credit: c, flagId, busy, onFlagAction }) {
  const lotFlag = c.holding_flags.find((f) => f.lot_level && f.id === flagId);
  if (!lotFlag || !c.held) return null;
  return (
    <div className="flag-actions">
      {lotFlag.status === 'open' && <button className="link" onClick={() => onFlagAction('inspect', lotFlag)} disabled={busy}>Inspect</button>}
      <button className="link danger" onClick={() => onFlagAction('confirm', lotFlag, [c.id])} disabled={busy}>Confirm → claw back</button>
      <button className="link" onClick={() => onFlagAction('clear', lotFlag)} disabled={busy}>Clear</button>
    </div>
  );
}

// Random spot check of the declared band (D47): not drawn, due (buttons to record the simulated
// inspector's finding), or its result. A drawn lot can't become tradable until it is checked.
function SpotCheckCell({ credit: c, busy, onSpotCheck, onFlagAction }) {
  const sc = c.spot_check;
  const terminal = c.state === 'tradable' || c.state === 'clawed_back';
  if (!sc) {
    if (c.photo_scan_id) return <div className="fine">spot check: photo at entry</div>;
    if (!c.spot_check_selected) return <div className="fine">spot check: not drawn</div>;
    if (terminal) return <div className="fine">spot check: none</div>;
    return (
      <div className="receipt-actions spot-due" title="Drawn at random for a spot check; the credit can't become tradable until it is checked">
        <span className="warn-text">Spot check due</span>
        <button className="link" onClick={() => onSpotCheck(c, c.contamination_pct)} disabled={busy}>agrees</button>
        <button className="link" onClick={() => onSpotCheck(c, SPOT_HEAVY_PCT)} disabled={busy}>heavy</button>
      </div>
    );
  }
  return (
    <div>
      {sc.worse
        ? <span className="error" title="Simulated spot check">spot check: {BAND_LABEL[sc.found_band]} · flag #{sc.flag_id}</span>
        : <span className="ok fine" title="Simulated spot check">✓ spot check: {BAND_LABEL[sc.found_band]}</span>}
      {sc.worse && <LotFlagActions credit={c} flagId={sc.flag_id} busy={busy} onFlagAction={onFlagAction} />}
    </div>
  );
}

export default function EscrowLedger({ credits, meta, demoNow, onCycle, busy, onReceipt, onSpotCheck, onFlagAction }) {
  // Moving time with nothing in escrow does nothing useful, and the app rewinds the clock on a
  // fresh dataset, so keep the time buttons off until a credit exists.
  const timeOff = busy || credits.length === 0;
  const [open, setOpen] = useState(null);
  const hold = meta?.placeholders.escrowHoldDays;

  return (
    <section className="card">
      <header className="card-head">
        <h2>Escrow ledger</h2>
        <div className="head-actions">
          <button onClick={() => onCycle(1)} disabled={timeOff}>+1 day</button>
          <button onClick={() => onCycle(7)} disabled={timeOff}>+7 days</button>
          <button onClick={() => onCycle(30)} disabled={timeOff}>+30 days</button>
        </div>
      </header>
      <p className="fine measure">
        Credits wait in escrow for {hold?.value} days ({hold?.label}) before maturing, and become tradable only after an
        audit covering the lot's ward and date has run and the lot has its MRF receipt (simulated; one more than{' '}
        {meta?.placeholders.mrfReceipt?.tolerancePct}% short opens a flag on that lot alone). An open or under-inspection audit flag
        puts them on hold (badge "Held"). {meta?.placeholders.lotSpotCheck && <>About {Math.round(meta.placeholders.lotSpotCheck.rate * 100)}% of lots
        ({meta.placeholders.lotSpotCheck.rateLabel}) are {meta.placeholders.lotSpotCheck.drawLabel}; a drawn lot also needs its spot check
        (simulated) to become tradable, and one that finds a worse band than declared holds that lot alone.</>}{' '}
        Time buttons move the <em>simulated</em> demo clock and run the escrow cycle.
      </p>

      {credits.length === 0 ? (
        <p className="muted">No credits yet. Scan a lot to issue one.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>#</th><th>Lot</th><th>Ward</th><th title={meta?.placeholders.bandingSource}>Band (placeholder rule)</th><th className="num">Credits</th><th>State</th><th title="Simulated MRF receipt (D33) and random spot check (D47)">Lot checks</th><th>Matures</th><th><span className="sr-only">Details</span></th></tr>
            </thead>
            <tbody>
              {[...credits].reverse().map((c) => (
                <Fragment key={c.id}>
                  <tr className={c.held ? 'row-held' : c.state === 'clawed_back' ? 'row-clawed' : ''}>
                    <td>{c.id}</td>
                    <td className="nowrap">
                      <a className="mono" href={`/lot/${c.lot_code}`} target="_blank" rel="noreferrer"
                        title={`${c.lot_code}: open the lot record and its printable QR label`}>…{c.lot_code.split('-').at(-1)}</a>
                      {(c.picker_id || c.swm_stream !== 'dry') && (
                        <div className="fine lot-meta">
                          {c.swm_stream !== 'dry' && `${c.swm_stream.replace('_', ' ')} stream`}
                          {c.swm_stream !== 'dry' && c.picker_id && ' · '}
                          {c.picker_id && <span className="lot-picker">{c.picker_id}</span>}
                        </div>
                      )}
                    </td>
                    <td className="nowrap">{c.ward_code}</td>
                    <td><span className={`band band-${c.band}`} title={c.band_source === 'mock_rule_based' ? meta?.placeholders.bandingSource : c.band_source}>{BAND_LABEL[c.band]}</span>
                      <div className="fine">{c.photo_scan_source === 'vision_llm' ? `photo scan #${c.photo_scan_id} (vision model)`
                        : c.photo_scan_source === 'demo_sample' ? `photo scan #${c.photo_scan_id} (illustrated sample)` : 'slider estimate'}</div></td>
                    <td className="num">{fmtNum(c.credit_value)}</td>
                    <td>
                      <span className={`state state-${c.state}`}>{STATE_LABEL[c.state]}</span>
                      {c.held && <span className="state state-held" title="An open or under-inspection audit flag covers this lot">Held · flag #{c.holding_flag_ids.join(', #')}</span>}
                      {c.state === 'clawed_back' && <span className="fine"> flag #{c.clawback_flag_id}</span>}
                    </td>
                    <td><ReceiptCell credit={c} busy={busy} onReceipt={onReceipt} onFlagAction={onFlagAction} />
                      <SpotCheckCell credit={c} busy={busy} onSpotCheck={onSpotCheck} onFlagAction={onFlagAction} /></td>
                    <td className={`nowrap ${new Date(c.matures_at) <= new Date(demoNow) ? '' : 'muted'}`}>{fmtDemoDate(c.matures_at)}</td>
                    <td>
                      <button className="link" onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id}>
                        {open === c.id ? 'Hide' : 'History'}
                      </button>
                    </td>
                  </tr>
                  {open === c.id && (
                    <tr className="row-detail"><td colSpan={9}><Timeline key={`${c.id}-${c.state}-${c.held}`} credit={c} /></td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
