// One header shape for every page: where the step happens in a lot's path, the title, one line,
// then the honesty tags on their own row so they read with the title instead of floating at the edge.
// `step` is the lot's path (1 intake, 2 audit, 3 escrow, 4 buyer); the cleanup track has none.
export default function PageHead({ step, where, title, lede, tags, side }) {
  return (
    <header className="page-head">
      <div className="page-head-text">
        {where && (
          <p className="page-where">
            {step ? <span className="page-step mono">Step {step} of 4</span> : null}
            <span>{where}</span>
          </p>
        )}
        <h1>{title}</h1>
        {lede && <p className="lede">{lede}</p>}
        {tags && <div className="page-tags">{tags}</div>}
      </div>
      {side}
    </header>
  );
}
