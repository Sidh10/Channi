import { useEffect, useId, useRef, useState } from 'react';
import { Info as InfoIcon } from 'lucide-react';

// The full honesty wording behind a short visible tag ("Simulated", "placeholder"): one tap away,
// so labels stay on screen without filling it with sentences (decisions.md D41).
export default function Info({ children, label = 'Details' }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!children) return null;
  return (
    <span className="info" ref={ref}>
      <button type="button" className="info-btn" aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }}>
        <InfoIcon size={14} />
      </button>
      {open && <span className="info-pop" role="tooltip" id={id}>{children}</span>}
    </span>
  );
}
