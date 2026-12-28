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

// The hero picture tells the whole idea in one frame: a ward photo of a sorted lot, the one item
// outside the declared stream, and what happens next. Every figure on it comes from /api/meta
// (placeholder cut-offs, factors and hold, D15-D17); the scene itself is an illustration.
function Step({ n, title, detail, tone }) {
  return (
    <div className={`hero-step ${tone ? `step-${tone}` : ''}`}>
      <span className="hero-step-n mono">{n}</span>
      <span className="hero-step-title">{title}</span>
      <span className="hero-step-detail mono">{detail}</span>
    </div>
  );
}

function HeroPicture({ meta }) {
  const cut = meta?.placeholders.bandCutoffsPct;
  const qf = meta?.placeholders.qualityFactors;
  const hold = meta?.placeholders.escrowHoldDays?.value;
  return (
    <Link to="/scan" className="hero-visual" aria-label="Open photo review">
      <div className="hero-scene">
        <img src="/hero/lot-scan.svg" alt="Illustration of a sorted dry-waste lot with one food container marked as outside the declared stream" />
        <span className="hero-scan" aria-hidden="true" />
        <span className="hero-tag hero-tag-stream mono">Declared: dry waste</span>
        <span className="hero-tag hero-tag-off mono">Off-stream: food (wet)</span>
        <span className="hero-tag hero-tag-ill">Illustration</span>
      </div>
      {cut && qf && (
        <div className="hero-steps">
          <Step n="1" title="Band from the photo" detail={`clean under ${cut.cleanBelowPct}% off-stream`} tone="clean" />
          <Step n="2" title="Credit by quality" detail={`× ${qf.clean} / ${qf.mixed} / ${qf.heavily_contaminated} per kg`} />
          <Step n="3" title="Ward audit + hold" detail={hold ? `${hold}-day escrow` : 'escrow'} />
          <Step n="4" title="Tradable or clawed back" detail="after the checks" tone="done" />
        </div>
      )}
    </Link>
  );
}

export default function Home({ meta, wards, credits, audit }) {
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
        <HeroPicture meta={meta} />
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
