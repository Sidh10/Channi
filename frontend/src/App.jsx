import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { fmtNum, receiptLog, spotCheckLog } from './format.js';
import { usePath } from './router.jsx';
import Shell from './components/Shell.jsx';
import Home from './pages/Home.jsx';
import Scan from './pages/Scan.jsx';
import Audit from './pages/Audit.jsx';
import Credits from './pages/Credits.jsx';
import Cleanup from './pages/Cleanup.jsx';
import Market from './pages/Market.jsx';

// Escrow time (decisions.md D19, D41). The synthetic ward logs end on 2026-08-02, so lots are stamped
// with a simulated date that starts there and only moves when the operator fast-forwards past the
// 28-day hold. It is never shown as a clock (D41): the screen shows real times, or days relative to it.
const SIM_START = '2026-08-02T10:00:00+05:30';
// The documented demo target (decisions.md D14): the largest synthetic ward.
const DEMO_WARD = 'SYN-W27';
const SIM_KEY = 'chhanni.demoNow';
// Activity wording per demo injection kind (D18, D29, D38).
const INJECT_WHAT = {
  round: 'rounded phantom entries',
  fabricate: 'fabricated phantom entries',
  pad: "phantom trips copied from the ward's own loads",
};

function loadSim() {
  try { return localStorage.getItem(SIM_KEY) || SIM_START; } catch { return SIM_START; }
}
function saveSim(iso) {
  try { localStorage.setItem(SIM_KEY, iso); } catch { /* private mode: lives in memory only */ }
}

export default function App() {
  const path = usePath();
  const [meta, setMeta] = useState(null);
  const [wards, setWards] = useState([]);
  const [credits, setCredits] = useState([]);
  const [audit, setAudit] = useState(null);
  const [simNow, setSimNow] = useState(loadSim);
  const [activity, setActivity] = useState([]);
  const [busy, setBusy] = useState(false);
  const [fatal, setFatal] = useState(null);
  // Bumped on reset so pages return to their defaults (credit ids restart at 1 after a reset).
  const [resetKey, setResetKey] = useState(0);

  const log = useCallback((text, tone = 'info') => {
    setActivity((a) => [{ id: Date.now() + Math.random(), at: new Date(), text, tone }, ...a].slice(0, 40));
  }, []);

  // Overlapping reloads can finish out of order; only the latest one may write state.
  const reloadSeq = useRef(0);
  const reload = useCallback(async () => {
    const seq = ++reloadSeq.current;
    try {
      const [m, w, c, a] = await Promise.all([api.meta(), api.wards(), api.credits(), api.latestAudit()]);
      if (seq !== reloadSeq.current) return;
      // A fresh dataset (e.g. reseeded from the CLI) with fast-forwarded time would break beat 2.
      if (c.credits.length === 0 && a === null) {
        setSimNow((now) => {
          if (now !== SIM_START) saveSim(SIM_START);
          return SIM_START;
        });
      }
      setMeta(m);
      setWards(w.wards);
      setCredits(c.credits);
      setAudit(a);
      setFatal(null);
    } catch (e) {
      if (seq === reloadSeq.current) setFatal(`Can't reach the server: ${e.message}`);
    }
  }, []);

  useEffect(() => { reload(); }, [reload]);

  const defaultWard = wards.some((w) => w.ward_code === DEMO_WARD) ? DEMO_WARD : wards[0]?.ward_code;
  const fastForwarded = new Date(simNow).getTime() > new Date(SIM_START).getTime();
  const logEnd = meta?.logWindow?.end;
  const simDay = new Date(new Date(simNow).getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
  const pastLogs = Boolean(logEnd && simDay > logEnd);

  async function settle() {
    const r = await api.escrowCycle(simNow);
    if (r.matured.length || r.released.length) {
      log(`Escrow: ${r.matured.length} matured, ${r.released.length} became tradable.`);
    }
  }

  async function act(fn) {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      log(e.message, 'error');
    } finally {
      setBusy(false);
      await reload();
    }
  }

  const fastForward = (days) => act(async () => {
    const next = new Date(new Date(simNow).getTime() + days * 86400000).toISOString();
    setSimNow(next);
    saveSim(next);
    const r = await api.escrowCycle(next);
    log(`Fast-forwarded ${days} days (simulated). ${r.matured.length} matured, ${r.released.length} became tradable.`);
  });

  const runAudit = () => act(async () => {
    log('Running the audit over every ward’s latest 28 days…');
    const r = await api.runAudit();
    log(`Audit #${r.runId}: ${r.wardsScored} wards scored, ${r.flaggedWards.length ? `flagged ${r.flaggedWards.join(', ')}` : 'none flagged'}.`,
      r.flaggedWards.length ? 'warn' : 'ok');
    await settle();
  });

  const inject = (body) => act(async () => {
    const r = await api.inject(body);
    const s = r.sizing;
    log(`Injected ${r.inserted} ${INJECT_WHAT[body.kind] ?? 'phantom entries'} into ${r.wardCode} `
      + `(${fmtNum(s.fraction * 100, 1)}% of its entries). Run the audit next.`, 'warn');
  });

  // creditIds (confirm only): the held credits the inspector chose to claw back (D34).
  const flagAction = (action, flag, creditIds = []) => act(async () => {
    if (action === 'inspect') {
      await api.inspectFlag(flag.id);
      log(`Flag #${flag.id}: inspection started. Its credits stay held.`);
    } else if (action === 'confirm') {
      const r = await api.confirmFlag(flag.id, creditIds);
      log(`Flag #${flag.id} confirmed: ${r.clawedBack.length} credit${r.clawedBack.length === 1 ? '' : 's'} clawed back`
        + `${r.clawedBack.length ? ` (#${r.clawedBack.join(', #')})` : ''}. Others it held are released from it.`, 'error');
      await settle();
    } else {
      await api.clearFlag(flag.id);
      log(`Flag #${flag.id} cleared: data found genuine.`, 'ok');
      await settle();
    }
  });

  // Simulated MRF receipt (D33) for a lot already in escrow.
  const recordReceipt = (credit, receivedKg) => act(async () => {
    const r = await api.mrfReceipt(credit.lot_id, { receivedKg, receivedAt: simNow });
    log(...receiptLog(credit.lot_code, r));
  });

  // Simulated spot check (D47) for a lot already in escrow: the inspector's contamination estimate.
  const recordSpotCheck = (credit, contaminationPct) => act(async () => {
    const r = await api.spotCheck(credit.lot_id, { contaminationPct, checkedAt: simNow });
    log(...spotCheckLog(credit.lot_code, r));
  });

  const reset = () => act(async () => {
    const r = await api.reset();
    setSimNow(SIM_START);
    saveSim(SIM_START);
    setActivity([]);
    setResetKey((k) => k + 1);
    log(`Demo reset in ${fmtNum(r.seconds, 1)} s: ${r.wards} synthetic wards, ${fmtNum(r.logs, 0)} trip log entries.`, 'ok');
  });

  const shared = { meta, wards, credits, audit, busy, log, defaultWard, simNow };
  let page;
  if (path === '/scan') {
    page = <Scan key={`scan-${resetKey}`} {...shared} pastLogs={pastLogs} onIssued={reload} />;
  } else if (path === '/audit') {
    page = <Audit key={`audit-${resetKey}`} {...shared} onRunAudit={runAudit} onInject={inject} onFlagAction={flagAction} />;
  } else if (path === '/credits') {
    page = <Credits key={`credits-${resetKey}`} {...shared} fastForwarded={fastForwarded} onFastForward={fastForward}
      onReceipt={recordReceipt} onSpotCheck={recordSpotCheck} onFlagAction={flagAction} />;
  } else if (path === '/market') {
    page = <Market key={`market-${resetKey}`} {...shared} />;
  } else if (path === '/cleanup') {
    page = <Cleanup key={`cleanup-${resetKey}`} {...shared} />;
  } else {
    page = <Home {...shared} />;
  }

  return (
    <Shell path={path} meta={meta} busy={busy} fatal={fatal} activity={activity} log={log} onReset={reset}
      credits={credits} audit={audit}>
      {page}
    </Shell>
  );
}
