import { ArrowRight, ImageUp, Store, ChartNoAxesColumn, IndianRupee, Leaf, Lock, QrCode, Scale, Truck } from 'lucide-react';
import { Link } from '../router.jsx';
import { fmtNum } from '../format.js';

// One title and one line each (Sidh, 22 Dec), grouped by where the lot is in its path, so the home page
// reads as the process a ward office, an auditor and a buyer each see, not a grid of features.
const STAGES = [
  {
    n: 1, to: '/scan', name: 'Intake', where: 'MCD ward office',
    items: [
      { icon: ImageUp, title: 'Photo review', line: 'A spot check from ward photos; dense piles and distant shots go to a person.' },
      { icon: Scale, title: 'Quality-weighted credits', line: 'Cleaner lots earn more credits per kilo.' },
      { icon: IndianRupee, title: 'Earn-as-you-Sort', line: 'Every scan triggers a picker payout, simulated here.' },
      { icon: QrCode, title: 'Lot QR label', line: 'Every lot prints a label that opens its record.' },
    ],
  },
  {
    n: 2, to: '/audit', name: 'Ward audit', where: 'Every ward’s trip logs',
    items: [
      { icon: ChartNoAxesColumn, title: 'Five statistical checks', line: 'They look for rounded, invented or inflated trip logs.' },
    ],
  },
  {
    n: 3, to: '/credits', name: 'Escrow', where: 'Before a credit trades',
    items: [
      { icon: Lock, title: 'Escrow and clawback', line: 'Credits wait out a hold and can be clawed back.' },
      { icon: Truck, title: 'MRF receipt check', line: 'A lot that arrives short is held on its own.' },
    ],
  },
  {
    n: 4, to: '/market', name: 'Buyers', where: 'Audited lots only', market: true,
    items: [
      { icon: Store, title: 'Buyer view', line: 'Buyers see only audited lots, with evidence; simulated, no price.' },
    ],
  },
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
            <img src="/samples/mixed-bin.svg" alt="Illustration of an unsorted bin bag" />
            <span className="vf-tag">Illustration, not a photo</span>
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

      <section className="path" aria-labelledby="path-title">
        <div className="path-head">
          <h2 id="path-title">How a lot moves</h2>
          <p className="fine">From the ward office to a buyer, with a check at every step</p>
        </div>
        <ol className="path-steps">
          {STAGES.filter((st) => !st.market || marketOn).map((st) => (
            <li key={st.n} className="path-step">
              <Link to={st.to} className="path-step-head">
                <span className="path-n mono">{st.n}</span>
                <span className="path-name">{st.name}</span>
                <span className="path-where">{st.where}</span>
              </Link>
              <ul className="path-items">
                {st.items.map((f) => (
                  <li key={f.title}>
                    <f.icon size={16} className="path-icon" aria-hidden="true" />
                    <span className="path-item-title">{f.title}</span>
                    <span className="path-item-line">{f.line}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        {cleanupOn && (
          <Link to="/cleanup" className="path-side">
            <Leaf size={16} className="path-icon" aria-hidden="true" />
            <span className="path-item-title">Cleanup credits</span>
            <span className="path-item-line">A separate track: low-value waste earns a receipt-gated credit in its own ledger.</span>
            <ArrowRight size={16} className="path-arrow" aria-hidden="true" />
          </Link>
        )}
      </section>
    </div>
  );
}
