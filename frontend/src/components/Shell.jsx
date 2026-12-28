import { useEffect, useRef, useState } from 'react';
import { History, Menu, RotateCcw, Settings2, X } from 'lucide-react';
import { Link } from '../router.jsx';
import { SYNTHETIC_LINE, fmtTime } from '../format.js';
import Info from './Info.jsx';
import OperatorToken from './OperatorToken.jsx';

const NAV = [
  { to: '/scan', label: 'Photos' },
  { to: '/audit', label: 'Audit' },
  { to: '/credits', label: 'Credits' },
  { to: '/market', label: 'Buyers', market: true },
  { to: '/cleanup', label: 'Cleanup', cleanup: true },
];

// The newest activity line pops up for a few seconds, so every action gets visible feedback
// wherever the presenter is on the site; the full list lives in the Activity drawer.
function Toast({ item }) {
  const [shown, setShown] = useState(null);
  useEffect(() => {
    if (!item) return undefined;
    setShown(item);
    const t = setTimeout(() => setShown(null), item.tone === 'error' ? 9000 : 6000);
    return () => clearTimeout(t);
  }, [item]);
  if (!shown) return null;
  return (
    <div className={`toast toast-${shown.tone}`} role="status">
      <span className="dot" aria-hidden="true" />
      <span>{shown.text}</span>
      <button className="icon-btn" onClick={() => setShown(null)} aria-label="Dismiss"><X size={16} /></button>
    </div>
  );
}

function Drawer({ open, onClose, title, children }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="drawer-wrap" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        tabIndex={-1} ref={ref}>
        <header className="drawer-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        {children}
      </aside>
    </div>
  );
}

function ResetButton({ onReset, busy }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button className={armed ? 'danger' : ''} disabled={busy}
      onClick={() => { if (armed) { setArmed(false); onReset(); } else setArmed(true); }}>
      <RotateCcw size={16} /> {armed ? 'Click again to wipe and reload' : 'Reset demo data'}
    </button>
  );
}

export default function Shell({ path, meta, busy, fatal, activity, log, onReset, children }) {
  const [drawer, setDrawer] = useState(null);
  const [menu, setMenu] = useState(false);
  const [seen, setSeen] = useState(0);
  const unread = Math.max(0, activity.length - seen);
  const cleanupOn = meta?.cleanupCredits?.enabled;
  const marketOn = meta?.market?.enabled;
  const needsToken = meta?.operatorToken?.required;

  useEffect(() => { setMenu(false); }, [path]);
  useEffect(() => { if (activity.length === 0) setSeen(0); }, [activity.length]);

  const openActivity = () => { setDrawer('activity'); setSeen(activity.length); };

  return (
    <div className="site">
      <header className="nav">
        <div className="nav-inner">
          <Link to="/" className="brand" aria-label="Chhanni home">
            <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 6h18l-2.4 12.2a2 2 0 0 1-2 1.8H7.4a2 2 0 0 1-2-1.8L3 6Z" />
              <path d="M7 10h10M8 14h8" />
            </svg>
            Chhanni
          </Link>
          <nav className={`nav-links ${menu ? 'open' : ''}`} aria-label="Main">
            {NAV.filter((n) => (!n.cleanup || cleanupOn) && (!n.market || marketOn)).map((n) => (
              <Link key={n.to} to={n.to} className={path === n.to ? 'active' : ''} aria-current={path === n.to ? 'page' : undefined}>
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="nav-tools">
            <button className="icon-btn with-count" onClick={openActivity} aria-label={`Activity, ${unread} new`}>
              <History size={18} />
              {unread > 0 && <span className="count">{unread}</span>}
            </button>
            <button className={`icon-btn ${needsToken ? 'with-count' : ''}`} onClick={() => setDrawer('operator')} aria-label="Operator settings">
              <Settings2 size={18} />
            </button>
            <button className="icon-btn nav-menu" onClick={() => setMenu((m) => !m)} aria-label="Menu" aria-expanded={menu}>
              {menu ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </header>

      <div className="notice" role="note">
        <span className="notice-dot" aria-hidden="true" />
        Synthetic ward data, simulated payments
        <span className="notice-more">· no live MCD data, no money moves</span>
      </div>
      {fatal && <div className="notice notice-error" role="alert">{fatal}</div>}

      <main className="main">{children}</main>

      <footer className="footer">
        <span>Chhanni · Team TREX · WasteChakra 2026</span>
        <span className="muted">{SYNTHETIC_LINE} <Info label="About the data">{meta?.dataNotice}</Info></span>
      </footer>

      <Toast item={activity[0]} />

      <Drawer open={drawer === 'activity'} onClose={() => setDrawer(null)} title="Activity">
        {activity.length === 0 ? <p className="muted pad">What you do shows up here.</p> : (
          <ul className="activity">
            {activity.map((a) => (
              <li key={a.id} className={`act act-${a.tone}`}>
                <span className="act-time mono">{fmtTime(a.at)}</span>
                <span>{a.text}</span>
              </li>
            ))}
          </ul>
        )}
      </Drawer>

      <Drawer open={drawer === 'operator'} onClose={() => setDrawer(null)} title="Operator">
        <div className="pad stack">
          {needsToken ? <OperatorToken log={log} /> : (
            <p className="muted">No operator token is set on this server, so anyone who can open this page can use these buttons. Set DEMO_TOKEN before sharing a public link.</p>
          )}
          <div className="stack-tight">
            <ResetButton onReset={onReset} busy={busy} />
            <p className="fine">Wipes lots, credits and audits and reloads the clean synthetic dataset.</p>
          </div>
        </div>
      </Drawer>
    </div>
  );
}
