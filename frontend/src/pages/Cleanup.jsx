import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtNum } from '../format.js';
import Info from '../components/Info.jsx';
import PageHead from '../components/PageHead.jsx';

// Cleanup credits for low-value waste (decisions.md D40). A separate ledger in kg received at an
// end-of-life facility: never added to the material credits above, never an EPR certificate, no
// payout rate. Receipts are simulated (typed in). Hidden when the API reports it switched off.
const STATE_LABEL = {
  awaiting_receipt: 'Awaiting receipt',
  held: 'Held · short receipt',
  verified: 'Verified',
  rejected: 'Rejected',
};
const STATE_CLASS = { awaiting_receipt: 'pending', held: 'held', verified: 'clean', rejected: 'heavy' };

export default function Cleanup({ meta, wards, defaultWard, simNow: demoNow, busy: appBusy, log }) {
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

  if (meta && !cfg?.enabled) {
    return <div className="page-head"><div><h1>Cleanup credits</h1><p className="lede">Switched off on this server (CLEANUP_CREDITS=off).</p></div></div>;
  }
  if (!cfg) return null;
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
      + 'It earns nothing until a facility receipt arrives.', 'ok');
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
    <div className="page-cleanup">
      <PageHead where="Separate track for low-value waste" title="Cleanup credits"
        lede="Low-value waste, like multilayer wrappers, earns a credit only for what a facility receives, never more than was collected."
        tags={<><span className="tag">Separate ledger · simulated <Info>{`Counts the weight the facility received, capped at the weight collected. Kept in its own unit and never added to the material credits. ${cfg.labels.notEpr}. ${cfg.labels.endOfLife}. Receipts: ${cfg.labels.receipt}. More than ${cfg.tolerancePct.value}% short (${cfg.tolerancePct.label}) holds the credit. Site factor: ${cfg.siteFactor.label}. ${cfg.labels.noPayout}. ${cfg.labels.notAudited}.`}</Info></span>
          <span className="fine">Not an EPR certificate · no payout rate · not audited yet</span></>} />

      <div className="cleanup-grid">
      <aside className="card">
        <div className="card-head"><h2>Record a collection</h2></div>
        <label className="field"><span className="label">Ward</span>
          <select value={wardCode} onChange={(e) => setWard(e.target.value)} disabled={off}>
            {wards.map((w) => <option key={w.ward_code} value={w.ward_code}>{w.ward_code}</option>)}
          </select>
        </label>
        <label className="field"><span className="label">Waste</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)} disabled={off}>
            {Object.entries(cfg.wasteKinds).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        <label className="field"><span className="label">Collected, kg <Info>Synthetic: typed in for the demo</Info></span>
          <input type="number" min="0.01" step="0.01" value={kg} onChange={(e) => setKg(e.target.value)} disabled={off} />
        </label>
        <button className="primary" onClick={collect} disabled={off || !wardCode || !(Number(kg) > 0)}>Record collection</button>
        <label className="field"><span className="label">Facility for the next receipt</span>
          <select value={facility} onChange={(e) => setFacility(e.target.value)} disabled={off}>
            {Object.entries(cfg.facilityKinds).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
      </aside>

      <section className="card">
      {error && <p className="error">{error}</p>}
      {data && (
        <div className="stats">
          <div className="stat"><span className="label">Verified</span><span className="figure tone-clean-text">{fmtNum(data.totals.verifiedKg)}</span><span className="fine">{cfg.unit}</span></div>
          <div className="stat"><span className="label">Lots</span><span className="figure">{lots.length}</span></div>
        </div>
      )}
      {lots.length === 0 ? (
        <div className="empty"><strong>No cleanup lots yet</strong><span className="muted">Record a collection to start one.</span></div>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>Lot</th><th className="num">Collected kg</th><th>Facility receipt <Info>{cfg.labels.receipt}</Info></th><th>State</th><th className="num">Credit kg</th></tr>
            </thead>
            <tbody>
              {lots.map((l) => (
                <tr key={l.id} className={l.state === 'held' ? 'row-held' : l.state === 'rejected' ? 'row-clawed' : ''}>
                  <td>
                    <span className="mono nowrap" title={l.lot_code}>…{l.lot_code.split('-').at(-1)}</span>
                    <div className="fine">{l.ward_code} · {cfg.wasteKinds[l.waste_kind]?.split(' (')[0] ?? l.waste_kind}</div>
                  </td>
                  <td className="num mono">{fmtNum(l.collected_kg)}</td>
                  <td>
                    {l.received_kg === null ? (
                      <div className="row-actions tight">
                        <button className="small" onClick={() => receipt(l, l.collected_kg)} disabled={off}>Matches</button>
                        <button className="small" onClick={() => receipt(l, Math.round(l.collected_kg * 80) / 100)} disabled={off}>20% short</button>
                      </div>
                    ) : (
                      <div>
                        {l.within_tolerance
                          ? <span className="ok mono">{fmtNum(l.received_kg)} kg{Number(l.received_kg) > Number(l.collected_kg) ? ' · credit capped at collected' : ''}</span>
                          : <span className="error mono">{fmtNum(l.received_kg)} kg · {fmtNum(l.shortfall_pct)}% short</span>}
                        <div className="fine">simulated · {cfg.facilityKinds[l.facility_kind]?.split(' (')[0]}</div>
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`chip tone-${STATE_CLASS[l.state]}`}>{STATE_LABEL[l.state]}</span>
                    {l.state === 'held' && (
                      <div className="row-actions tight">
                        <button className="small" onClick={() => resolve(l, 'verify')} disabled={off}>Verify</button>
                        <button className="small danger" onClick={() => resolve(l, 'reject')} disabled={off}>Reject</button>
                      </div>
                    )}
                  </td>
                  <td className="num mono">{l.credit_kg === null ? '—' : fmtNum(l.credit_kg)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </section>
      </div>
    </div>
  );
}
