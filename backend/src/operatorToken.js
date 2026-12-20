// Shared operator token for the routes that change audit or escrow state (decisions.md D32).
// Not real authentication: one token per demo machine, no users or roles. With DEMO_TOKEN unset
// the routes are open, which is safe only because the API listens on 127.0.0.1 (listen.js).
import { createHash, timingSafeEqual } from 'node:crypto';

export const TOKEN_HEADER = 'x-demo-token';
export const MIN_TOKEN_LENGTH = 16;

const digest = (s) => createHash('sha256').update(String(s)).digest();

export function operatorGuard(token) {
  if (!token) return (_req, _res, next) => next();
  if (token.length < MIN_TOKEN_LENGTH) {
    throw new Error(`DEMO_TOKEN must be at least ${MIN_TOKEN_LENGTH} characters (decisions.md D32)`);
  }
  const want = digest(token);
  return (req, res, next) => {
    const got = req.get(TOKEN_HEADER);
    if (got && timingSafeEqual(digest(got), want)) return next();
    res.status(401).json({ error: 'operator token required: set it in the dashboard header (decisions.md D32)' });
  };
}
