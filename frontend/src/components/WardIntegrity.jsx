import { Fragment, useState } from 'react';
import { CHECK_LABEL, FLAG_STATUS_LABEL, fmtDemoDate, fmtNum, fmtQ, qParts } from '../format.js';

const KIND_LABEL = {
  round: 'Rounded phantom entries',
  fabricate: 'Fabricated phantom entries',
  pad: 'Phantom trips copied from its own loads (+50%)',
};
const PLACEMENT_LABEL = { spread: 'spread over the window', last_day: 'all on the last day' };

// Strongest evidence for a ward: its smallest q. Flag scores keep full precision; the stored
// confidence_score is rounded to 4 dp (so strong flags read 0 there).
function wardQ(w) {
  const qs = w.flags.map((f) => f.score).filter((q) => q !== null && q !== undefined);
  return qs.length ? Math.min(...qs) : w.confidence_score;
}

function Hints({ hints }) {
  if (!hints?.n) return null;
  const what = hints.level === 'entry'
    ? `${hints.n} entries worth inspecting first (exact multiples of ${hints.multiple_of_t} t)`
    : `${hints.n} day${hints.n === 1 ? '' : 's'} worth inspecting first`;
  return <div className="fine">{what}. May include genuine values and miss tampered ones, so this is not a list of tampered entries.</div>;
}

// The history flag's own numbers: reported vs the ward's own forecast (SYNTHETIC past windows).
function HistoryNote({ metrics }) {
  const h = metrics?.history;
  if (!h?.ratio_to_forecast) return null;
  return (
    <div className="fine">
      Reported {h.ratio_to_forecast.toFixed(2)}× its own forecast from its {h.forecast_windows} most recent past windows
      (city-wide change removed). A genuine local change looks the same, so inspect before confirming.
    </div>
  );
}

// Confirm claws back only the credits the inspector ticks (D34); the others this flag holds are
// released from it. Nothing is ticked by default: the ward-level evidence doesn't say which lot cheated.
function ConfirmPicker({ flag, held, onAction, onCancel, busy }) {
  const [chosen, setChosen] = useState([]);
  const toggle = (id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  return (
    <div className="confirm-picker">
      <div className="fine">Tick the credits to claw back. The other credits this flag holds are released from it (another open flag may still hold them).</div>
      {held.length === 0 ? <div className="muted">This flag holds no credits.</div> : (
        <ul className="pick-list">
          {held.map((c) => (
            <li key={c.id}>
              <label className="check">
                <input type="checkbox" checked={chosen.includes(c.id)} onChange={() => toggle(c.id)} />
                {' '}credit #{c.id} · lot …{c.lot_code.split('-').at(-1)} · {fmtNum(c.credit_value)} credits
                {c.mrf_receipt ? (c.mrf_receipt.within_tolerance ? ' · MRF receipt matches' : ` · MRF receipt ${fmtNum(c.mrf_receipt.shortfall_pct)}% short`) : ' · no MRF receipt yet'}
              </label>
            </li>
          ))}
        </ul>
      )}
      {held.length > 0 && chosen.length === 0 && (
        <div className="fine warn-text">Tick at least one credit to confirm. If the data is genuine, cancel and use Clear instead.</div>
      )}
      <div className="flag-actions">
        {/* With credits held and none ticked, confirming would claw back nothing and release them all:
            on stage that is a mis-click, not a decision, so it needs a tick first (D46). The API still
            accepts an empty list (D34). */}
        <button className="danger" onClick={() => onAction('confirm', flag, chosen)} disabled={busy || (held.length > 0 && chosen.length === 0)}>
          Confirm flag · claw back {chosen.length} credit{chosen.length === 1 ? '' : 's'}
        </button>
        <button onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
}

// q with a real superscript exponent; aria-label keeps fmtQ's wording for screen readers.
function QValue({ q }) {
  const p = qParts(q);
  if (p.text !== undefined) return <span className="qv">{p.text}</span>;
  return <span className="qv" aria-label={fmtQ(q)}>{p.prefix}<sup>{p.exp}</sup></span>;
}

function FlagRow({ flag, metrics, credits, onAction, busy }) {
  const active = flag.status === 'open' || flag.status === 'under_inspection';
  const [picking, setPicking] = useState(false);
  const held = credits.filter((c) => c.held && c.holding_flag_ids.includes(flag.id));
  return (
    <div className={`flag flag-${flag.status}`}>
      <div className="flag-line">
        <strong>#{flag.id} {CHECK_LABEL[flag.check_type] ?? flag.check_type}</strong>
        <span className="mono">q = <QValue q={flag.score} /></span>
        <span className={`fstatus fstatus-${flag.status}`}>{FLAG_STATUS_LABEL[flag.status]}</span>
      </div>
      <Hints hints={flag.hints} />
      {flag.check_type === 'history' && <HistoryNote metrics={metrics} />}
      {active && !picking && (
        <div className="flag-actions">
          {flag.status === 'open' && <button onClick={() => onAction('inspect', flag)} disabled={busy}>Start inspection</button>}
          <button className="danger" onClick={() => setPicking(true)} disabled={busy}>Confirm → choose credits to claw back ({held.length} held)</button>
          <button onClick={() => onAction('clear', flag)} disabled={busy}>Clear (data genuine)</button>
        </div>
      )}
      {active && picking && <ConfirmPicker flag={flag} held={held} onAction={onAction} onCancel={() => setPicking(false)} busy={busy} />}
    </div>
  );
}

export default function WardIntegrity({ audit, wards, credits = [], defaultWard, busy, onRunAudit, onInject, onFlagAction }) {
  const [wardCode, setWardCode] = useState(defaultWard);
  const [kind, setKind] = useState('round');
  const [placement, setPlacement] = useState('spread');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const target = wardCode ?? defaultWard;

  const rows = audit ? audit.wards.filter((w) => !flaggedOnly || w.flagged) : [];
  const nFlagged = audit ? audit.wards.filter((w) => w.flagged).length : 0;

  return (
    <section className="card card-tall">
      <header className="card-head">
        <h2><span className="step">2</span> Audit the ward logs</h2>
        <button className="primary" onClick={onRunAudit} disabled={busy}>{busy ? 'Working…' : 'Run audit'}</button>
      </header>

      <div className="inject">
        <span className="inject-title">Demo tampering</span>
        <div className="inject-controls">
        <select value={target ?? ''} onChange={(e) => setWardCode(e.target.value)} aria-label="Ward to tamper">
          {wards.map((w) => <option key={w.ward_code} value={w.ward_code}>{w.ward_code}</option>)}
        </select>
        <select className="inject-kind" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Tamper kind">
          {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={kind === 'pad' ? 'spread' : placement} onChange={(e) => setPlacement(e.target.value)}
          aria-label="Placement" disabled={kind === 'pad'}>
          {Object.entries(PLACEMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button onClick={() => onInject({ wardCode: target, kind, placement: kind === 'pad' ? 'spread' : placement })}
          disabled={busy || !target}>Inject into log</button>
        </div>
      </div>
      <p className="fine">
        Injection appends synthetic phantom entries to the ward's trip log in the current 28-day window, at the default size
        validated on held-out runs. The audit never sees which entries were injected.
      </p>

      {!audit ? (
        <p className="muted">No audit run yet. Run the audit to score every ward.</p>
      ) : (
        <>
          <div className="audit-summary">
            <span>Audit run #{audit.run.id} · window {fmtDemoDate(audit.run.periodStart)} – {fmtDemoDate(audit.run.periodEnd)}</span>
            <span className={nFlagged ? 'flag-count hot' : 'flag-count'}>{nFlagged} of {audit.wards.length} wards flagged</span>
            <label className="check push-end"><input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} /> flagged only</label>
          </div>
          <div className="table-scroll tall">
            <table>
              <thead>
                <tr><th>Rank</th><th>Ward</th><th>Zone</th><th className="num">Strongest evidence (q)</th><th>Result</th></tr>
              </thead>
              <tbody>
                {rows.map((w) => (
                  <Fragment key={w.ward_code}>
                    <tr className={w.flagged ? 'row-flagged' : ''}>
                      <td>{audit.wards.indexOf(w) + 1}</td>
                      <td className="nowrap" title={w.name}><strong>{w.ward_code}</strong></td>
                      <td className="nowrap">{w.zone}</td>
                      <td className="num mono"><QValue q={wardQ(w)} /></td>
                      <td>
                        {w.flagged
                          ? <span className="flagged-note">Flagged · {w.flags.length} check{w.flags.length === 1 ? '' : 's'} below</span>
                          : <span className="ok">No anomaly at q ≤ 0.01</span>}
                      </td>
                    </tr>
                    {/* Flag details get the full table width, so the evidence and actions never squeeze. */}
                    {w.flagged && (
                      <tr className="row-flagged row-flag-detail">
                        <td colSpan={5}>
                          <div className="flags">
                            {w.flags.map((f) => <FlagRow key={f.id} flag={f} metrics={w.metrics} credits={credits} onAction={onFlagAction} busy={busy} />)}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fine">
            q = Benjamini–Hochberg-adjusted p-value, the smallest across the ward's five checks (Benford first digit,
            round-number excess, socio-economic baseline, single-day spikes, jump vs the ward's own past 28-day windows). Lower =
            stronger evidence of an anomaly; a ward is flagged at q ≤ 0.01. It ranks evidence. It is not a probability that the data
            is genuine. On synthetic data these checks caught rounded entries (≥ 1.5% of a ward's entries) and fabricated entries when
            numerous (≥ 30%) or bunched on one day (≥ 5%). A ward that starts reporting about 1.5× its usual was caught in 94% of
            synthetic runs, but only if wards typically vary about 5% month to month (a synthetic assumption; about 1 in 3 at 10%).
            Smaller over-reporting (1.3× or less) is not reliably detected, nor is a ward that has always over-reported.
          </p>
        </>
      )}
    </section>
  );
}
