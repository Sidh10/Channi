import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { BAND_LABEL, fmtDemoDate, fmtNum } from '../format.js';
import { Link } from '../router.jsx';
import Info from '../components/Info.jsx';
import PageHead from '../components/PageHead.jsx';

// Buyer view (decisions.md D49), as its own page (D41). Lists only lots whose credit is tradable (audit
// passed, nothing holds them, MRF receipt recorded). A synthetic buyer can reserve one and then mark it
// bought: SIMULATED, no price, no money, and the credit stays tradable. Each lot has an audit evidence
// summary, never a certificate. Switched off when the API reports MARKET_VIEW=off.
const KIND_SHORT = { bulk_generator: 'Bulk generator', recycler: 'Recycler', producer: 'Producer (EPR)' };
const STREAM_SHORT = { wet: 'Wet', dry: 'Dry', sanitary: 'Sanitary', special_care: 'Special care' };
const RES_LABEL = { reserved: 'Reserved', purchased: 'Bought (simulated)' };
const BAND_TONE = { clean: 'clean', mixed: 'mixed', heavily_contaminated: 'heavy' };
const BUYER_RE = /^SYN-BUYER-[0-9]{4,6}$/;

export default function Market({ meta, credits, busy: appBusy, log }) {
  const cfg = meta?.market;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState('bulk_generator');
  const [buyer, setBuyer] = useState('SYN-BUYER-0001');

  const load = useCallback(async () => {
    try {
      setData(await api.market());
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  // Reload whenever the set of tradable credits changes (escrow cycle, reset).
  const tradableKey = credits.filter((c) => c.state === 'tradable').map((c) => c.id).join(',');
  useEffect(() => { if (cfg?.enabled) load(); }, [cfg?.enabled, load, tradableKey, credits.length]);

  if (meta && !cfg?.enabled) {
    return <div className="page-head"><div><h1>Buyers</h1><p className="lede">Switched off on this server (MARKET_VIEW=off).</p></div></div>;
  }
  if (!cfg) return null;
  const off = busy || appBusy;
  const buyerRef = buyer.trim().toUpperCase();
  const buyerOk = BUYER_RE.test(buyerRef);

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

  const short = (code) => `…${code.split('-').at(-1)}`;
  const reserve = (l) => run(async () => {
    await api.reserveLot({ creditId: l.credit_id, buyerKind: kind, buyerRef });
    log(`Lot ${short(l.lot_code)} reserved by ${buyerRef} (${KIND_SHORT[kind].toLowerCase()}, simulated). No price is set.`);
  });
  const purchase = (l) => run(async () => {
    await api.purchaseReservation(l.reservation.id);
    log(`Lot ${short(l.lot_code)} marked bought by ${l.reservation.buyer_ref} (simulated): no money moved, the credit stays tradable.`);
  });
  const cancel = (l) => run(async () => {
    await api.cancelReservation(l.reservation.id);
    log(`Reservation of lot ${short(l.lot_code)} cancelled; the lot is offered again.`);
  });

  const lots = data?.lots ?? [];
  const n = data?.notOffered;
  const waiting = n ? n.pending + n.matured : 0;

  return (
    <div className="page-market">
      <PageHead step={4} where="Bulk generators, recyclers and producers" title="Buyers"
        lede="Only lots that cleared escrow, the ward audit and the MRF receipt are offered, each with its audit evidence."
        tags={<span className="tag">Simulated · no price <Info>{`What a bulk generator, recycler or producer would see. Each lot comes with a one-page audit evidence summary a buyer could attach to its own records; it is not a certificate. ${cfg.labels.noPrice}.`}</Info></span>} />

      <div className="buyer-form">
        <label className="field"><span className="label">Buyer</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)} disabled={off}>
            {Object.entries(cfg.buyerKinds).map(([k, label]) => <option key={k} value={k} title={label}>{KIND_SHORT[k] ?? k}</option>)}
          </select>
        </label>
        <label className="field"><span className="label">Buyer ID <Info>{cfg.labels.buyerId}</Info></span>
          <input type="text" className="mono" value={buyer} onChange={(e) => setBuyer(e.target.value)} disabled={off} spellCheck={false}
            aria-invalid={!buyerOk} />
        </label>
        <p className="fine buyer-kind-note">{cfg.buyerKinds[kind]}.</p>
      </div>
      {!buyerOk && <p className="error">Buyer ID must be SYN-BUYER- and 4-6 digits: no real company names in the demo.</p>}

      <section className="card">
        {error && <p className="error">{error}</p>}
        {lots.length === 0 ? (
          <div className="empty">
            <strong>No lot is tradable yet</strong>
            <span className="muted">A lot is offered once its hold is over, an audit covered it with nothing holding it, and its MRF receipt is in.</span>
            <Link to="/credits" className="button">Go to Credits</Link>
          </div>
        ) : (
          <div className="table-scroll buyer-table">
            <table>
              <thead>
                <tr>
                  <th>Lot</th><th>Band</th><th className="num">Declared kg</th>
                  <th className="num">MRF received kg <Info>{meta.placeholders?.mrfReceipt?.label}</Info></th>
                  <th className="num">Credits <Info>{data.unit}</Info></th>
                  <th>Audit <Info>{cfg.labels.confidence}</Info></th><th>Buyer</th>
                </tr>
              </thead>
              <tbody>
                {lots.map((l) => (
                  <tr key={l.credit_id}>
                    <td className="nowrap">
                      <a className="mono" href={`/evidence/${l.lot_code}`} title={`Audit evidence summary for ${l.lot_code}`}>{short(l.lot_code)}</a>
                      <div className="fine">{l.ward_code} · {STREAM_SHORT[l.swm_stream] ?? l.swm_stream}</div>
                    </td>
                    <td><span className={`chip tone-${BAND_TONE[l.band]}`}>{BAND_LABEL[l.band]}</span><div className="fine">{fmtNum(l.contamination_pct, 1)}% est.</div></td>
                    <td className="num mono">{fmtNum(l.weight_kg)}</td>
                    <td className="num mono">{fmtNum(l.received_kg)}<div className="fine">simulated</div></td>
                    <td className="num mono">{fmtNum(l.credit_value)}</td>
                    <td>
                      <span className="ok nowrap">Run #{l.audit_run_id}</span>
                      <div className="fine nowrap">score {fmtNum(l.confidence_score, 2)} · to {fmtDemoDate(`${l.audit_period_end}T12:00:00+05:30`)}</div>
                    </td>
                    <td>
                      {l.reservation ? (
                        <div>
                          <span className={`chip tone-${l.reservation.status === 'purchased' ? 'clean' : 'mixed'}`}>{RES_LABEL[l.reservation.status]}</span>
                          <div className="fine nowrap">{l.reservation.buyer_ref} · {KIND_SHORT[l.reservation.buyer_kind]}</div>
                          {l.reservation.status === 'reserved' && (
                            <div className="row-actions tight">
                              <button className="small" onClick={() => purchase(l)} disabled={off}>Mark bought</button>
                              <button className="small" onClick={() => cancel(l)} disabled={off}>Cancel</button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="row-actions tight">
                          <button className="small" onClick={() => reserve(l)} disabled={off || !buyerOk}>Reserve</button>
                          <a className="button small" href={`/evidence/${l.lot_code}`}>Evidence</a>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {n && (
          <p className="fine">Not offered: {waiting} credit{waiting === 1 ? '' : 's'} still in escrow, {n.clawed_back} clawed back.</p>
        )}
      </section>
    </div>
  );
}
