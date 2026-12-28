import { Fragment, useEffect, useState } from 'react';
import { FastForward } from 'lucide-react';
import { api } from '../api.js';
import { BAND_LABEL, CHECK_LABEL, SPOT_HEAVY_PCT, STATE_LABEL, fmtNum, fmtSystem } from '../format.js';
import { Link } from '../router.jsx';
import Info from '../components/Info.jsx';
import PageHead from '../components/PageHead.jsx';

// Escrow ledger (decisions.md D9, D17, D33, D34, D41). Time in escrow is simulated so the hold can be
// shown live; it is shown only as days left, never as a clock.
const DAY = 86400000;
const STATE_TONE = { pending: 'pending', matured: 'mixed', tradable: 'clean', clawed_back: 'heavy' };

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
            <li className="tl tl-held"><strong>Held</strong> by audit flag #{e.audit_flag_id} while inspected</li>
          )}
          <li className={`tl tl-${e.to_state}`}>
            <strong>{STATE_LABEL[e.to_state]}</strong> {e.reason ? `· ${e.reason}` : ''}
            {e.audit_flag_id && <> · flag #{e.audit_flag_id}</>}
            <span className="muted mono"> {fmtSystem(e.created_at)}</span>
          </li>
        </Fragment>
      ))}
      {credit.held && (
        <li className="tl tl-held">
          <strong>Held</strong> · {credit.holding_flags.map((f) => `#${f.id} ${CHECK_LABEL[f.check_type] ?? f.check_type}${f.lot_level ? ' (this lot only)' : ''}`).join('; ')}
          <span className="muted mono"> since {fmtSystem(credit.held_since)}</span>
        </li>
      )}
    </ol>
  );
}

// Simulated MRF receipt (D33): its result, or buttons to record one; a short receipt's own lot-level
// flag gets its inspect / confirm / clear actions here (it is not in the ward table).
function ReceiptCell({ credit: c, busy, onReceipt, onFlagAction }) {
  const r = c.mrf_receipt;
  const terminal = c.state === 'tradable' || c.state === 'clawed_back';
  if (!r) {
    if (terminal) return <span className="muted">None</span>;
    return (
      <div className="row-actions tight">
        <button className="small" onClick={() => onReceipt(c, c.weight_kg)} disabled={busy}>Matches</button>
        <button className="small" onClick={() => onReceipt(c, Math.round(c.weight_kg * 80) / 100)} disabled={busy}>20% short</button>
      </div>
    );
  }
  return (
    <div>
      {r.within_tolerance
        ? <span className="ok mono">{fmtNum(r.received_kg)} kg</span>
        : <span className="error mono">{fmtNum(r.received_kg)} kg · {fmtNum(r.shortfall_pct)}% short</span>}
      {r.flag_id && <LotFlagActions credit={c} flagId={r.flag_id} busy={busy} onFlagAction={onFlagAction} />}
    </div>
  );
}

// Lot-level flag actions (a short MRF receipt, D33, or a worse spot check, D47): the flag is not in the ward table.
function LotFlagActions({ credit: c, flagId, busy, onFlagAction }) {
  const lotFlag = c.holding_flags.find((f) => f.lot_level && f.id === flagId);
  if (!lotFlag || !c.held) return null;
  return (
    <div className="row-actions tight">
      {lotFlag.status === 'open' && <button className="small" onClick={() => onFlagAction('inspect', lotFlag)} disabled={busy}>Inspect</button>}
      <button className="small danger" onClick={() => onFlagAction('confirm', lotFlag, [c.id])} disabled={busy}>Claw back</button>
      <button className="small" onClick={() => onFlagAction('clear', lotFlag)} disabled={busy}>Clear</button>
    </div>
  );
}

// Random spot check of the declared band (D47): not drawn, due (buttons to record the simulated
// inspector's finding), or its result. A drawn lot can't become tradable until it is checked.
function SpotCheckCell({ credit: c, busy, onSpotCheck, onFlagAction }) {
  const sc = c.spot_check;
  const terminal = c.state === 'tradable' || c.state === 'clawed_back';
  if (!sc) {
    if (c.photo_scan_id) return <div className="fine">Spot check: photo at entry</div>;
    if (!c.spot_check_selected) return <div className="fine">Spot check: not drawn</div>;
    if (terminal) return <div className="fine">Spot check: none</div>;
    return (
      <div className="spot-due" title="Drawn at random for a spot check; the credit can't become tradable until it is checked">
        <span className="warn-text">Spot check due</span>
        <div className="row-actions tight">
          <button className="small" onClick={() => onSpotCheck(c, c.contamination_pct)} disabled={busy}>Agrees</button>
          <button className="small" onClick={() => onSpotCheck(c, SPOT_HEAVY_PCT)} disabled={busy}>Heavy</button>
        </div>
      </div>
    );
  }
  return (
    <div className="spot-done">
      {sc.worse
        ? <span className="error">Spot check: {BAND_LABEL[sc.found_band]} · flag #{sc.flag_id}</span>
        : <span className="ok fine">Spot check: {BAND_LABEL[sc.found_band]}</span>}
      {sc.worse && <LotFlagActions credit={c} flagId={sc.flag_id} busy={busy} onFlagAction={onFlagAction} />}
    </div>
  );
}

function matures(c, simNow) {
  if (c.state === 'tradable' || c.state === 'clawed_back') return '—';
  const days = Math.ceil((new Date(c.matures_at).getTime() - new Date(simNow).getTime()) / DAY);
  return days > 0 ? `in ${days} day${days === 1 ? '' : 's'}` : 'Hold ended';
}

export default function Credits({ credits, meta, simNow, onFastForward, fastForwarded, busy, onReceipt, onSpotCheck, onFlagAction }) {
  const [open, setOpen] = useState(null);
  const p = meta?.placeholders;
  const hold = p?.escrowHoldDays;
  const count = (fn) => credits.filter(fn).length;
  const tradableValue = credits.filter((c) => c.state === 'tradable').reduce((a, c) => a + Number(c.credit_value), 0);

  return (
    <div className="page-credits">
      <PageHead step={3} where={hold ? `Escrow, ${hold.value}-day hold (placeholder)` : 'Escrow'} title="Credits"
        lede="Every credit waits in escrow. It trades only once audited, receipted, spot-checked if drawn, and unflagged."
        side={(
        <div className="head-side">
          <button className="large" onClick={() => onFastForward(30)} disabled={busy || credits.length === 0}>
            <FastForward size={18} /> Skip past the hold
          </button>
          <span className="fine">
            Simulated 30 days{fastForwarded ? ' · already skipped' : ''}{' '}
            <Info>{`Moves simulated escrow time 30 days so the ${hold?.value}-day hold (${hold?.label}) can be shown live, then runs the escrow cycle. No clock is shown.`}</Info>
          </span>
        </div>
        )} />

      <section className="stats stats-row">
        <div className="stat"><span className="label">In escrow</span><span className="figure">{count((c) => c.state === 'pending' || c.state === 'matured')}</span></div>
        <div className="stat"><span className="label">Held by a flag</span><span className={`figure ${count((c) => c.held) ? 'tone-mixed-text' : ''}`}>{count((c) => c.held)}</span></div>
        <div className="stat"><span className="label">Tradable</span><span className="figure tone-clean-text">{count((c) => c.state === 'tradable')}</span>
          <span className="fine mono">{fmtNum(tradableValue)} credits</span></div>
        <div className="stat"><span className="label">Clawed back</span><span className={`figure ${count((c) => c.state === 'clawed_back') ? 'tone-heavy-text' : ''}`}>{count((c) => c.state === 'clawed_back')}</span></div>
      </section>

      <section className="card">
        {credits.length === 0 ? (
          <div className="empty">
            <strong>No credits yet</strong>
            <span className="muted">Review a lot photo to issue the first one.</span>
            <Link to="/scan" className="button primary">Review photos</Link>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>#</th><th>Lot</th><th>Ward</th>
                  <th>Band <Info>{p?.bandingSource}</Info></th>
                  <th className="num">Credits</th><th>State</th>
                  <th>Lot checks <Info>{`MRF receipt: ${p?.mrfReceipt?.label}. More than ${p?.mrfReceipt?.tolerancePct}% short opens a flag on that lot alone.`
                    + (p?.lotSpotCheck ? ` Spot check: about ${Math.round(p.lotSpotCheck.rate * 100)}% of lots without a photo (${p.lotSpotCheck.rateLabel}) are ${p.lotSpotCheck.drawLabel}; a drawn lot needs its spot check to become tradable, and a worse band than declared holds that lot alone. ${p.lotSpotCheck.label}.` : '')}</Info></th>
                  <th>Matures</th><th><span className="sr-only">History</span></th>
                </tr>
              </thead>
              <tbody>
                {[...credits].reverse().map((c) => (
                  <Fragment key={c.id}>
                    <tr className={c.held ? 'row-held' : c.state === 'clawed_back' ? 'row-clawed' : ''}>
                      <td className="muted mono">{c.id}</td>
                      <td className="nowrap">
                        <a className="mono" href={`/lot/${c.lot_code}`} target="_blank" rel="noreferrer" title={`${c.lot_code}: lot record and QR label`}>
                          …{c.lot_code.split('-').at(-1)}
                        </a>
                        <div className="fine">
                          {c.photo_scan_source === 'vision_llm' ? 'photo, vision model' : c.photo_scan_source === 'demo_sample' ? 'photo, sample' : 'set by hand'}
                          {c.picker_id && ` · ${c.picker_id}`}
                        </div>
                      </td>
                      <td className="nowrap">{c.ward_code}</td>
                      <td><span className={`chip tone-${c.band === 'heavily_contaminated' ? 'heavy' : c.band}`}>{BAND_LABEL[c.band]}</span></td>
                      <td className="num mono">{fmtNum(c.credit_value)}</td>
                      <td>
                        <div className="state-cell">
                          <span className={`chip tone-${STATE_TONE[c.state]}`}>{STATE_LABEL[c.state]}</span>
                          {c.held && <span className="chip tone-held">Held · #{c.holding_flag_ids.join(', #')}</span>}
                          {c.state === 'clawed_back' && <span className="fine">flag #{c.clawback_flag_id}</span>}
                        </div>
                      </td>
                      <td><ReceiptCell credit={c} busy={busy} onReceipt={onReceipt} onFlagAction={onFlagAction} />
                        <SpotCheckCell credit={c} busy={busy} onSpotCheck={onSpotCheck} onFlagAction={onFlagAction} /></td>
                      <td className="nowrap muted">{matures(c, simNow)}</td>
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
    </div>
  );
}
