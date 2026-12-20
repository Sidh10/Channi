// Where the API listens (decisions.md D32). Loopback only by default, so nothing else on the venue
// network can reach the demo (reset, inject, flags). Binding any other host is refused unless
// DEMO_TOKEN is set, so an exposed API always has the operator token on its write routes.
// Not real authentication: one shared token for a demo machine, no users or roles.
const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);
export const isLoopback = (host) => LOOPBACK.has(host);

export function listenConfig(env = process.env) {
  const port = env.PORT === undefined || env.PORT === '' ? 4000 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a whole number from 1 to 65535, got "${env.PORT}"`);
  }
  const host = env.HOST || '127.0.0.1';
  if (!isLoopback(host) && !env.DEMO_TOKEN) {
    throw new Error(`refusing to listen on ${host}: binding beyond this machine needs DEMO_TOKEN set (decisions.md D32)`);
  }
  return { host, port };
}
