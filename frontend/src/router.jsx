import { useEffect, useState } from 'react';

// Tiny client-side router: real paths (/scan, /audit, ...) so every page has its own URL. The API
// server sends index.html for any non-/api path (backend/src/app.js), so deep links and reloads work.
const EVENT = 'chhanni:navigate';

export function navigate(to) {
  if (to === window.location.pathname) return;
  window.history.pushState({}, '', to);
  window.dispatchEvent(new Event(EVENT));
  window.scrollTo({ top: 0 });
}

export function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const update = () => setPath(window.location.pathname);
    window.addEventListener('popstate', update);
    window.addEventListener(EVENT, update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener(EVENT, update);
    };
  }, []);
  return path;
}

// An <a> that navigates without a page load (keeps ctrl/cmd-click working).
export function Link({ to, children, className, ...rest }) {
  function onClick(e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  }
  return <a href={to} className={className} onClick={onClick} {...rest}>{children}</a>;
}
