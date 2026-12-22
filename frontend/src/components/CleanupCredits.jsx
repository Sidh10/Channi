import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtNum } from '../format.js';

// Cleanup credits for low-value waste (decisions.md D40). A separate ledger in kg received at an
// end-of-life facility: never added to the material credits above, never an EPR certificate, no
// payout rate. Receipts are simulated (typed in). Hidden when the API reports it switched off.
const STATE_LABEL = {
  awaiting_receipt: 'Awaiting receipt',
  held: 'Held · short receipt',
  verified: 'Verified',
  rejected: 'Rejected',
};
const STATE_CLASS = { awaiting_receipt: 'pending', held: 'held', verified: 'tradable', rejected: 'clawed_back' };

export default function CleanupCredits({ meta, wards, defaultWard, demoNow, appBusy, log }) {
  const cfg = meta?.cleanupCredits;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ward, setWard] = useState('');
  const [kind, setKind] = useState('multilayer_packaging');
  const [kg, setKg] = useState('40');
  const [facility, setFacility] = useState('co_processing');

  const load = useCallback(async () => {
    try {
      setData(await api.cleanup());
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { if (cfg?.enabled) load(); }, [cfg?.enabled, load]);

  if (!cfg?.enabled) return null;
  const wardCode = ward || defaultWard || '';
  const off = busy || appBusy;

  async function run(fn) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      log(e.message, 'error');
    } finally {
      setBusy(false);
      await load();
    }
  }

  const collect = () => run(async () => {
    const r = await api.cleanupLot({ wardCode, wasteKind: kind, collectedKg: kg, collectedAt: demoNow });
    log(`Cleanup lot …${r.lot.lot_code.split('-').at(-1)} recorded: ${fmtNum(r.lot.collected_kg)} kg collected in ${wardCode}. `
      + 'It earns nothing until a facility receipt arrives.');
  });

  const receipt = (lot, receivedKg) => run(async () => {
    const r = await api.cleanupReceipt(lot.id, { receivedKg, facilityKind: facility, receivedAt: demoNow });
    const code = `…${lot.lot_code.split('-').at(-1)}`;
    if (r.credit.state === 'verified') {
      const capped = Number(r.receipt.received_kg) > Number(r.receipt.collected_kg);
      log(`Cleanup lot ${code}: simulated receipt ${fmtNum(r.receipt.received_kg)} kg, verified at `
        + (capped ? `${fmtNum(r.credit.credit_kg)} kg: capped at the weight collected.` : 'the received weight.'));
    } else {
      log(`Cleanup lot ${code}: simulated receipt ${fmtNum(r.receipt.received_kg)} kg is ${fmtNum(r.receipt.shortfall_pct)}% short `
        + 'of what was collected. Held for inspection: waste may not have reached the facility.', 'warn');
    }
  });

  const resolve = (lot, outcome) => run(async () => {
    const r = await api.cleanupResolve(lot.id, outcome);
    log(`Cleanup lot …${lot.lot_code.split('-').at(-1)} ${r.credit.state}${r.credit.state === 'verified' ? ` at ${fmtNum(r.credit.credit_kg)} kg received` : ': no cleanup credit'}.`,
      r.credit.state === 'rejected' ? 'error' : 'info');
  });

  const lots = data?.lots ?? [];

  return (
    <section className="card">
      <header className="card-head">
        <h2>Cleanup credits <span className="tag tag-mock">Separate ledger · simulated</span></h2>
      </header>
      <p className="fine measure">
        For waste with little or no recycling value, such as multilayer wrappers. A cleanup credit counts only the weight an
        end-of-life facility says it received, never more than was collected, and only once that receipt exists. It is kept in its own unit and never added to
        the material credits. {cfg.labels.notEpr}. {cfg.labels.endOfLife}.
      </p>

      <div className="cleanup-form">
        <label>Ward
          <select value={wardCode} onChange={(e) => setWard(e.target.value)} disabled={off}>
            {wards.map((w) => <option key={w.ward_code} value={w.ward_code}>{w.ward_code}</option>)}
          </select>
        </label>
        <label>Waste
          <select value={kind} onChange={(e) => setKind(e.target.value)} disabled={off}>
            {Object.entries(cfg.wasteKinds).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        <label title="Synthetic: typed in for the demo">Collected kg
          <input type="number" min="0.01" step="0.01" value={kg} onChange={(e) => setKg(e.target.value)} disabled={off} />
        </label>
        <button onClick={collect} disabled={off || !wardCode || !(Number(kg) > 0)}>Record collection</button>
      </div>
      <label className="receipt-choice">Facility for the next receipt
        <select value={facility} onChange={(e) => setFacility(e.target.value)} disabled={off}>
          {Object.entries(cfg.facilityKinds).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </label>

      {error && <p className="error">{error}</p>}
      {lots.length === 0 ? (
        <p className="muted">No cleanup lots yet.</p>
      ) : (
        <div className="table-scroll cleanup-table">
          <table>
            <thead>
              <tr><th>Lot</th><th className="num">Collected kg</th><th title={cfg.labels.receipt}>Facility receipt</th><th>State</th><th className="num" title={cfg.unit}>Credit kg</th></tr>
            </thead>
            <tbody>
              {lots.map((l) => (
                <tr key={l.id} className={l.state === 'held' ? 'row-held' : l.state === 'rejected' ? 'row-clawed' : ''}>
                  <td>
                    <span className="mono nowrap" title={l.lot_code}>…{l.lot_code.split('-').at(-1)}</span>
                    <div className="fine">{l.ward_code} · {cfg.wasteKinds[l.waste_kind]?.split(' (')[0] ?? l.waste_kind}</div>
                  </td>
                  <td className="num">{fmtNum(l.collected_kg)}</td>
                  <td>
                    {l.received_kg === null ? (
                      <div className="receipt-actions">
                        <button className="link" onClick={() => receipt(l, l.collected_kg)} disabled={off}>matches</button>
                        <button className="link" onClick={() => receipt(l, Math.round(l.collected_kg * 80) / 100)} disabled={off}>20% short</button>
                      </div>
                    ) : (
                      <div>
                        {l.within_tolerance
                          ? <span className="ok">✓ {fmtNum(l.received_kg)} kg{Number(l.received_kg) > Number(l.collected_kg) ? ' · credit capped at collected' : ''}</span>
                          : <span className="error">{fmtNum(l.received_kg)} kg · {fmtNum(l.shortfall_pct)}% short</span>}
                        <div className="fine">simulated · {cfg.facilityKinds[l.facility_kind]?.split(' (')[0]}</div>
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`state state-${STATE_CLASS[l.state]}`}>{STATE_LABEL[l.state]}</span>
                    {l.state === 'held' && (
                      <div className="flag-actions">
                        <button className="link" onClick={() => resolve(l, 'verify')} disabled={off}>Verify</button>
                        <button className="link danger" onClick={() => resolve(l, 'reject')} disabled={off}>Reject</button>
                      </div>
                    )}
                  </td>
                  <td className="num">{l.credit_kg === null ? '—' : fmtNum(l.credit_kg)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && (
        <p className="cleanup-total">
          Verified: <strong className="mono">{fmtNum(data.totals.verifiedKg)}</strong> {cfg.unit}
          <span className="fine"> · not added to material credits</span>
        </p>
      )}
      <p className="fine measure">
        Receipts: {cfg.labels.receipt}. More than {cfg.tolerancePct.value}% short of what was collected ({cfg.tolerancePct.label})
        holds the credit for inspection. Site factor: {cfg.siteFactor.label}. {cfg.labels.noPayout}.
        {' '}{cfg.labels.notAudited}.
      </p>
    </section>
  );
}
