import { Fragment, useState } from 'react';
import { Play, FlaskConical } from 'lucide-react';
import { CHECK_LABEL, FLAG_STATUS_LABEL, fmtDemoDate, fmtNum, fmtQ, qParts } from '../format.js';
import Info from '../components/Info.jsx';
import PageHead from '../components/PageHead.jsx';

// Beat 2 (decisions.md D7, D13, D14, D18, D29, D34): tamper a ward's log, audit, act on the flag.
const KIND_LABEL = {
  round: 'Rounded phantom entries',
  fabricate: 'Fabricated phantom entries',
  pad: 'Phantom trips copied from its own loads (+50%)',
};
const PLACEMENT_LABEL = { spread: 'Spread over the window', last_day: 'All on the last day' };

const Q_NOTE = 'q = Benjamini–Hochberg-adjusted p-value, the smallest across the ward’s five checks (Benford first digit, '
  + 'round-number excess, socio-economic baseline, single-day spikes, jump vs the ward’s own past 28-day windows). Lower = '
  + 'stronger evidence; a ward is flagged at q ≤ 0.01. It ranks evidence. It is not a probability that the data is genuine.';
const CATCH_NOTE = 'On synthetic data these checks caught rounded entries (≥ 1.5% of a ward’s entries) and fabricated entries when '
  + 'numerous (≥ 30%) or bunched on one day (≥ 5%). A ward that starts reporting about 1.5× its usual was caught in 94% of '
  + 'synthetic runs, but only if wards typically vary about 5% month to month (a synthetic assumption; about 1 in 3 at 10%). '
  + 'Smaller over-reporting (1.3× or less) is not reliably detected, nor is a ward that has always over-reported.';

// Strongest evidence for a ward: its smallest q (flag scores keep full precision).
function wardQ(w) {
  const qs = w.flags.map((f) => f.score).filter((q) => q !== null && q !== undefined);
  return qs.length ? Math.min(...qs) : w.confidence_score;
}

function Hints({ hints }) {
  if (!hints?.n) return null;
  const what = hints.level === 'entry'
    ? `${hints.n} entries worth inspecting first (exact multiples of ${hints.multiple_of_t} t)`
    : `${hints.n} day${hints.n === 1 ? '' : 's'} worth inspecting first`;
  return <span className="fine">{what} <Info>May include genuine values and miss tampered ones, so this is not a list of tampered entries.</Info></span>;
}

function HistoryNote({ metrics }) {
  const h = metrics?.history;
  if (!h?.ratio_to_forecast) return null;
  return (
    <span className="fine">
      Reported {h.ratio_to_forecast.toFixed(2)}× its own forecast{' '}
      <Info>{`Forecast from its ${h.forecast_windows} most recent past windows (synthetic), city-wide change removed. A genuine local change looks the same, so inspect before confirming.`}</Info>
    </span>
  );
}

// q with a real superscript exponent; aria-label keeps fmtQ's wording for screen readers.
function QValue({ q }) {
  const p = qParts(q);
  if (p.text !== undefined) return <span className="qv">{p.text}</span>;
  return <span className="qv" aria-label={fmtQ(q)}>{p.prefix}<sup>{p.exp}</sup></span>;
}

// Confirm claws back only the credits the inspector ticks (D34). Nothing is ticked by default.
function ConfirmPicker({ flag, held, onAction, onCancel, busy }) {
  const [chosen, setChosen] = useState([]);
  const toggle = (id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  return (
    <div className="confirm-picker">
      <span className="label">Tick the credits to claw back. The rest are released from this flag.</span>
      {held.length === 0 ? <span className="muted">This flag holds no credits.</span> : (
        <ul className="pick-list">
          {held.map((c) => (
            <li key={c.id}>
              <label className="check">
                <input type="checkbox" checked={chosen.includes(c.id)} onChange={() => toggle(c.id)} />
                Credit #{c.id} · lot …{c.lot_code.split('-').at(-1)} · <span className="mono">{fmtNum(c.credit_value)}</span> credits
                <span className="muted">
                  {c.mrf_receipt ? (c.mrf_receipt.within_tolerance ? ' · receipt matches' : ` · receipt ${fmtNum(c.mrf_receipt.shortfall_pct)}% short`) : ' · no receipt yet'}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {held.length > 0 && chosen.length === 0 && (
        <span className="fine warn-text">Tick at least one credit to confirm. If the data is genuine, cancel and use Clear instead.</span>
      )}
      <div className="row-actions">
        {/* With credits held and none ticked, confirming would claw back nothing and release them all:
            on stage that is a mis-click, not a decision, so it needs a tick first (D46). The API still
            accepts an empty list (D34). */}
        <button className="danger" onClick={() => onAction('confirm', flag, chosen)} disabled={busy || (held.length > 0 && chosen.length === 0)}>
          Claw back {chosen.length} credit{chosen.length === 1 ? '' : 's'}
        </button>
        <button onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
}

function FlagCard({ flag, metrics, credits, onAction, busy }) {
  const active = flag.status === 'open' || flag.status === 'under_inspection';
  const [picking, setPicking] = useState(false);
  const held = credits.filter((c) => c.held && c.holding_flag_ids.includes(flag.id));
  return (
    <div className={`flag flag-${flag.status}`}>
      <div className="flag-line">
        <strong>{CHECK_LABEL[flag.check_type] ?? flag.check_type}</strong>
        <span className="mono">q = <QValue q={flag.score} /></span>
        <span className={`chip tone-${flag.status === 'cleared' ? 'clean' : flag.status === 'confirmed' ? 'heavy' : 'mixed'}`}>
          #{flag.id} {FLAG_STATUS_LABEL[flag.status]}
        </span>
      </div>
      <Hints hints={flag.hints} />
      {flag.check_type === 'history' && <HistoryNote metrics={metrics} />}
      {active && !picking && (
        <div className="row-actions">
          {flag.status === 'open' && <button onClick={() => onAction('inspect', flag)} disabled={busy}>Start inspection</button>}
          <button className="danger" onClick={() => setPicking(true)} disabled={busy}>Confirm · claw back ({held.length} held)</button>
          <button onClick={() => onAction('clear', flag)} disabled={busy}>Clear, data genuine</button>
        </div>
      )}
      {active && picking && <ConfirmPicker flag={flag} held={held} onAction={onAction} onCancel={() => setPicking(false)} busy={busy} />}
    </div>
  );
}

export default function Audit({ audit, wards, credits = [], defaultWard, busy, onRunAudit, onInject, onFlagAction }) {
  const [wardCode, setWardCode] = useState(defaultWard);
  const [kind, setKind] = useState('round');
  const [placement, setPlacement] = useState('spread');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const target = wardCode ?? defaultWard;

  const rows = audit ? audit.wards.filter((w) => !flaggedOnly || w.flagged) : [];
  const nFlagged = audit ? audit.wards.filter((w) => w.flagged).length : 0;
  const heldCredits = credits.filter((c) => c.held).length;

  return (
    <div className="page-audit">
      <PageHead step={2} where="Every ward’s trip logs, latest 28 days" title="Ward audit"
        lede="Five statistical checks on every ward’s trip logs. A flag holds that ward’s credits."
        side={(
          <button className="primary large" onClick={onRunAudit} disabled={busy}>
            <Play size={18} /> {busy ? 'Working…' : 'Run audit'}
          </button>
        )} />

      <div className="audit-grid">
        <section className="card">
          <div className="stats">
            <div className="stat">
              <span className="label">Wards scored</span>
              <span className="figure">{audit ? audit.wards.length : '—'}</span>
            </div>
            <div className="stat">
              <span className="label">Flagged</span>
              <span className={`figure ${nFlagged ? 'tone-heavy-text' : ''}`}>{audit ? nFlagged : '—'}</span>
            </div>
            <div className="stat">
              <span className="label">Credits held</span>
              <span className="figure">{heldCredits}</span>
            </div>
            <div className="stat stat-wide">
              <span className="label">Window</span>
              <span className="stat-text">{audit ? `${fmtDemoDate(audit.run.periodStart)} – ${fmtDemoDate(audit.run.periodEnd)}` : 'Latest 28 days'}</span>
              <span className="fine">synthetic logs</span>
            </div>
          </div>

          {!audit ? (
            <div className="empty">
              <strong>No audit yet</strong>
              <span className="muted">Run the audit to score all {wards.length || 40} wards.</span>
            </div>
          ) : (
            <>
              <div className="table-tools">
                <span className="label">Ranked by evidence <Info>{Q_NOTE}</Info></span>
                <label className="check"><input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} /> Flagged only</label>
              </div>
              <div className="table-scroll tall">
                <table>
                  <thead>
                    <tr><th>#</th><th>Ward</th><th>Zone</th><th className="num">Strongest q</th><th>Result</th></tr>
                  </thead>
                  <tbody>
                    {rows.map((w) => (
                      <Fragment key={w.ward_code}>
                        <tr className={w.flagged ? 'row-flagged' : ''}>
                          <td className="muted mono">{audit.wards.indexOf(w) + 1}</td>
                          <td className="nowrap" title={w.name}><strong>{w.ward_code}</strong></td>
                          <td className="nowrap muted">{w.zone}</td>
                          <td className="num mono"><QValue q={wardQ(w)} /></td>
                          <td>
                            {w.flagged
                              ? <span className="chip tone-heavy">Flagged · {w.flags.length}</span>
                              : <span className="muted">No anomaly</span>}
                          </td>
                        </tr>
                        {w.flagged && (
                          <tr className="row-flagged row-detail">
                            <td colSpan={5}>
                              <div className="flags">
                                {w.flags.map((f) => <FlagCard key={f.id} flag={f} metrics={w.metrics} credits={credits} onAction={onFlagAction} busy={busy} />)}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="fine">What it catches, and what it misses <Info>{CATCH_NOTE}</Info></p>
            </>
          )}
        </section>

        <aside className="card tamper">
          <div className="card-head">
            <h2><FlaskConical size={18} aria-hidden="true" /> Demo tampering</h2>
          </div>
          <p className="fine">
            Add phantom entries to one ward’s log, then run the audit. It is never told which rows were added.{' '}
            <Info>Synthetic entries appended to the latest 28-day window, at the default size validated on held-out runs.</Info>
          </p>
          <label className="field">
            <span className="label">Ward</span>
            <select value={target ?? ''} onChange={(e) => setWardCode(e.target.value)}>
              {wards.map((w) => <option key={w.ward_code} value={w.ward_code}>{w.ward_code} · {w.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="label">Kind</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="label">Placement</span>
            <select value={kind === 'pad' ? 'spread' : placement} onChange={(e) => setPlacement(e.target.value)} disabled={kind === 'pad'}>
              {Object.entries(PLACEMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <button onClick={() => onInject({ wardCode: target, kind, placement: kind === 'pad' ? 'spread' : placement })}
            disabled={busy || !target}>Inject into log</button>
        </aside>
      </div>
    </div>
  );
}
