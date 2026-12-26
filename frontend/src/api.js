// Thin client for the backend API (backend/src/app.js). Errors carry the HTTP status.

// Operator token (decisions.md D32): entered once per browser when the API has DEMO_TOKEN set, and
// sent on every request. Kept in localStorage on the demo laptop only; not real authentication.
const TOKEN_KEY = 'chhanni.operatorToken';
export function getOperatorToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}
export function setOperatorToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // private mode etc.: the token just won't survive a reload
  }
}

async function request(method, path, body) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const token = getOperatorToken();
  if (token) headers['x-demo-token'] = token;
  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `${res.status} ${res.statusText}`);
    err.status = res.status;
    if (data.duplicateOf) err.duplicateOf = data.duplicateOf;
    throw err;
  }
  return data;
}

export const api = {
  meta: () => request('GET', '/api/meta'),
  wards: () => request('GET', '/api/wards'),
  quote: (body) => request('POST', '/api/quote', body),
  scanSamples: () => request('GET', '/api/scan/samples'),
  scanSample: (sampleId) => request('POST', '/api/scan/sample', { sampleId }),
  scanPhoto: (body) => request('POST', '/api/scan/photo', body),
  submitLot: (body) => request('POST', '/api/lots', body),
  credits: () => request('GET', '/api/credits'),
  // What a QR label resolves to (D39). Read-only.
  lotByCode: (code) => request('GET', `/api/lots/by-code/${encodeURIComponent(code)}`),
  creditEvents: (id) => request('GET', `/api/credits/${id}/events`),
  // 204 (no finished audit yet) → null.
  latestAudit: () => request('GET', '/api/audit/latest'),
  runAudit: () => request('POST', '/api/audit/run', {}),
  escrowCycle: (now) => request('POST', '/api/escrow/cycle', { now }),
  inspectFlag: (id) => request('POST', `/api/flags/${id}/inspect`),
  // creditIds: the held credits to claw back; the rest are released from this flag (D34).
  confirmFlag: (id, creditIds) => request('POST', `/api/flags/${id}/confirm`, { creditIds }),
  // Simulated MRF receipt (D33): the operator types the received weight.
  mrfReceipt: (lotId, body) => request('POST', `/api/lots/${lotId}/mrf-receipt`, body),
  // Simulated spot check of the declared band (D47): the operator types the inspector's estimate.
  spotCheck: (lotId, body) => request('POST', `/api/lots/${lotId}/spot-check`, body),
  clearFlag: (id) => request('POST', `/api/flags/${id}/clear`),
  // Cleanup credits (D40): separate ledger; receipt and resolve are operator routes.
  cleanup: () => request('GET', '/api/cleanup'),
  cleanupLot: (body) => request('POST', '/api/cleanup/lots', body),
  cleanupReceipt: (id, body) => request('POST', `/api/cleanup/lots/${id}/receipt`, body),
  cleanupResolve: (id, outcome) => request('POST', `/api/cleanup/lots/${id}/resolve`, { outcome }),
  // Buyer view (D49): simulated reserve / buy, no price; evidence summary is read-only.
  market: () => request('GET', '/api/market'),
  evidence: (code) => request('GET', `/api/market/evidence/${encodeURIComponent(code)}`),
  reserveLot: (body) => request('POST', '/api/market/reservations', body),
  purchaseReservation: (id) => request('POST', `/api/market/reservations/${id}/purchase`),
  cancelReservation: (id) => request('POST', `/api/market/reservations/${id}/cancel`),
  inject: (body) => request('POST', '/api/demo/inject', body),
  reset: () => request('POST', '/api/demo/reset'),
};
