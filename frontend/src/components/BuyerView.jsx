import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { BAND_LABEL, fmtDemoDate, fmtNum } from '../format.js';

// Buyer view (decisions.md D49). Lists only lots whose credit is tradable (audit passed, nothing holds
// them, MRF receipt recorded). A synthetic buyer can reserve one and then mark it bought: SIMULATED,
// no price, no money, and the credit stays tradable. Each lot has an audit evidence summary, never a
// certificate. Hidden when the API reports it switched off (MARKET_VIEW=off).
const KIND_SHORT = { bulk_generator: 'Bulk generator', recycler: 'Recycler', producer: 'Producer (EPR)' };
const STREAM_SHORT = { wet: 'Wet', dry: 'Dry', sanitary: 'Sanitary', special_care: 'Special care' };
const RES_LABEL = { reserved: 'Reserved', purchased: 'Bought (simulated)' };
const BUYER_RE = /^SYN-BUYER-[0-9]{4,6}$/;

export default function BuyerView({ meta, credits, appBusy, log }) {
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

  if (!cfg?.enabled) return null;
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
    <section className="card">
      <header className="card-head">
        <h2>Buyer view <span className="tag tag-mock">Simulated · no price</span></h2>
      </header>
      <p className="fine measure">
        What a bulk generator, recycler or producer would see: only lots that cleared escrow, passed the ward audit with
        nothing holding them, and have an MRF receipt. Each comes with a one-page audit evidence summary a buyer could attach
        to its own records. {cfg.labels.noPrice}.
      </p>

      <div className="buyer-form">
        <label>Buyer
          <select value={kind} onChange={(e) => setKind(e.target.value)} disabled={off}>
            {Object.entries(cfg.buyerKinds).map(([k, label]) => <option key={k} value={k} title={label}>{KIND_SHORT[k] ?? k}</option>)}
          </select>
        </label>
        <label title={cfg.labels.buyerId}>Buyer ID (synthetic)
          <input type="text" className="mono" value={buyer} onChange={(e) => setBuyer(e.target.value)} disabled={off} spellCheck={false}
            aria-invalid={!buyerOk} />
        </label>
        <p className="fine buyer-kind-note">{cfg.buyerKinds[kind]}.</p>
      </div>
      {!buyerOk && <p className="error">Buyer ID must be SYN-BUYER- and 4-6 digits: no real company names in the demo.</p>}

      {error && <p className="error">{error}</p>}
      {lots.length === 0 ? (
        <p className="muted">
          No lot is tradable yet. A lot is offered once its hold is over, an audit covered it with nothing holding it, and its
          MRF receipt is in.
        </p>
      ) : (
        <div className="table-scroll buyer-table">
          <table>
            <thead>
              <tr>
                <th>Lot</th><th>Band</th><th className="num">Declared kg</th><th className="num" title={meta.placeholders?.mrfReceipt?.label}>MRF received kg</th>
                <th className="num" title={data.unit}>Credits</th><th title={cfg.labels.confidence}>Audit</th><th>Buyer</th>
              </tr>
            </thead>
            <tbody>
              {lots.map((l) => (
                <tr key={l.credit_id}>
                  <td>
                    <a className="mono nowrap" href={`/evidence/${l.lot_code}`} title={`Audit evidence summary for ${l.lot_code}`}>{short(l.lot_code)}</a>
                    <div className="fine">{l.ward_code} · {STREAM_SHORT[l.swm_stream] ?? l.swm_stream}</div>
                  </td>
                  <td>{BAND_LABEL[l.band]}<div className="fine">{fmtNum(l.contamination_pct, 1)}% est.</div></td>
                  <td className="num">{fmtNum(l.weight_kg)}</td>
                  <td className="num">{fmtNum(l.received_kg)}<div className="fine">simulated</div></td>
                  <td className="num">{fmtNum(l.credit_value)}</td>
                  <td>
                    <span className="ok nowrap">✓ run #{l.audit_run_id}</span>
                    <div className="fine nowrap">score {fmtNum(l.confidence_score, 2)} · to {fmtDemoDate(`${l.audit_period_end}T12:00:00+05:30`)}</div>
                  </td>
                  <td>
                    {l.reservation ? (
                      <div>
                        <span className={`state state-${l.reservation.status === 'purchased' ? 'tradable' : 'matured'}`}>{RES_LABEL[l.reservation.status]}</span>
                        <div className="fine nowrap">{l.reservation.buyer_ref} · {KIND_SHORT[l.reservation.buyer_kind]}</div>
                        {l.reservation.status === 'reserved' && (
                          <div className="flag-actions">
                            <button className="link" onClick={() => purchase(l)} disabled={off}>Mark bought</button>
                            <button className="link" onClick={() => cancel(l)} disabled={off}>Cancel</button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flag-actions">
                        <button className="link" onClick={() => reserve(l)} disabled={off || !buyerOk}>Reserve</button>
                        <a className="link" href={`/evidence/${l.lot_code}`}>Evidence</a>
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
        <p className="fine">
          Not offered: {waiting} credit{waiting === 1 ? '' : 's'} still in escrow, {n.clawed_back} clawed back.
          {' '}Audit score: {cfg.labels.confidence}.
        </p>
      )}
    </section>
  );
}
