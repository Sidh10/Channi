import { ArrowRight, Camera, ImageUp, Store, ChartNoAxesColumn, IndianRupee, Leaf, Lock, QrCode, Scale, Truck } from 'lucide-react';
import { Link } from '../router.jsx';
import { fmtNum } from '../format.js';

// One title and one line each: the presenter explains the rest (Sidh, 22 Dec).
const FEATURES = [
  { to: '/scan', icon: ImageUp, title: 'Photo review', line: 'A spot check from ward photos; dense piles and distant shots go to a person.' },
  { to: '/scan', icon: Scale, title: 'Quality-weighted credits', line: 'Cleaner lots earn more credits per kilo.' },
  { to: '/scan', icon: IndianRupee, title: 'Earn-as-you-Sort', line: 'Every scan triggers a picker payout, simulated here.' },
  { to: '/audit', icon: ChartNoAxesColumn, title: 'Ward audit', line: 'Five statistical checks look for rounded, invented or inflated trip logs.' },
  { to: '/credits', icon: Lock, title: 'Escrow and clawback', line: 'Credits wait out a hold and can be clawed back.' },
  { to: '/credits', icon: Truck, title: 'MRF receipt check', line: 'A lot that arrives short is held on its own.' },
  { to: '/credits', icon: QrCode, title: 'Lot QR label', line: 'Every lot prints a label that opens its record.' },
  { to: '/market', icon: Store, title: 'Buyer view', line: 'Buyers see only audited lots, with evidence; simulated, no price.', market: true },
  { to: '/cleanup', icon: Leaf, title: 'Cleanup credits', line: 'Low-value waste earns a separate, receipt-gated credit.', cleanup: true },
];

function Band({ name, range, tone }) {
  return (
    <div className={`hero-band tone-${tone}`}>
      <span className="dot" aria-hidden="true" />
      <span>{name}</span>
      <span className="mono muted">{range}</span>
    </div>
  );
}

export default function Home({ meta, wards, credits, audit }) {
  const cut = meta?.placeholders.bandCutoffsPct;
  const cleanupOn = meta?.cleanupCredits?.enabled;
  const marketOn = meta?.market?.enabled;
  const flagged = audit ? audit.wards.filter((w) => w.flagged).length : null;
  const inEscrow = credits.filter((c) => c.state === 'pending' || c.state === 'matured').length;
  const held = credits.filter((c) => c.held).length;

  return (
    <div className="home">
      <section className="hero">
        <div className="hero-copy">
          <h1>Pay more for cleaner waste. Check every credit.</h1>
          <p className="lede">
            Chhanni prices recycling credits by how well a lot is sorted, then audits the ward data behind each one before it can trade.
          </p>
          <div className="hero-actions">
            <Link to="/scan" className="button primary large"><ImageUp size={18} /> Review photos</Link>
            <Link to="/audit" className="button large">Run the audit <ArrowRight size={18} /></Link>
          </div>
        </div>
        <Link to="/scan" className="hero-visual" aria-label="Open photo review">
          <div className="viewfinder viewfinder-hero">
            <img src="/samples/mixed-bin.svg" alt="" />
            <span className="corner tl" /><span className="corner tr" /><span className="corner bl" /><span className="corner br" />
          </div>
          {cut && (
            <div className="hero-bands">
              <Band name="Clean" range={`< ${cut.cleanBelowPct}%`} tone="clean" />
              <Band name="Mixed" range={`${cut.cleanBelowPct}–${cut.heavyFromPct}%`} tone="mixed" />
              <Band name="Heavily contaminated" range={`≥ ${cut.heavyFromPct}%`} tone="heavy" />
            </div>
          )}
        </Link>
      </section>

      <section className="live-strip" aria-label="Right now">
        <Link to="/audit" className="live-item">
          <span className="label">Wards watched</span>
          <span className="figure">{wards.length || '—'}</span>
          <span className="fine">synthetic</span>
        </Link>
        <Link to="/audit" className="live-item">
          <span className="label">Flagged in last audit</span>
          <span className={`figure ${flagged ? 'tone-heavy-text' : ''}`}>{flagged ?? '—'}</span>
          <span className="fine">{audit ? `audit #${audit.run.id}` : 'no audit yet'}</span>
        </Link>
        <Link to="/credits" className="live-item">
          <span className="label">Credits in escrow</span>
          <span className="figure">{fmtNum(inEscrow, 0)}</span>
          <span className="fine">{held ? `${held} held by a flag` : 'none held'}</span>
        </Link>
      </section>

      <section className="features" aria-labelledby="features-title">
        <h2 id="features-title">What it does</h2>
        <div className="feature-grid">
          {FEATURES.filter((f) => (!f.cleanup || cleanupOn) && (!f.market || marketOn)).map((f) => (
            <Link key={f.title} to={f.to} className="feature">
              <f.icon size={20} className="feature-icon" aria-hidden="true" />
              <span className="feature-title">{f.title}</span>
              <span className="feature-line">{f.line}</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
