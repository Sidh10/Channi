# Decisions index

One line per entry in `docs/decisions.md`. CLAUDE.md loads this index instead of the full 35 KB log, to save tokens on every session. **Before changing code or wording that touches a decision, read that full entry in `docs/decisions.md`.** The full log wins wherever this index is shorter.

- D1: MVP scope is Layers B+C: audit engine + escrow; banding coarse; UPI a stub.
- D2: Three contamination bands only; never polymer-level purity (evidence restated in D21).
- D3: No real blockchain; escrow is a Postgres state machine (paper wording corrected in D22).
- D4: UPI payments are sandbox/stub only, no money moves.
- D5: Synthetic ward data with injected tampering; calibrated only to CRDT 11,862 TPD (D23).
- D6: Ground-truth source list, superseded by D23.
- D7: Two-beat demo is the fixed target (scan → value changes; tamper → flagged before tradable).
- D8: Team TREX.
- D9: Escrow transitions enforced by DB triggers; `tradable` and `clawed_back` terminal; not a security boundary.
- D10: Repo layout and tooling; schema changes go in new numbered migrations, never edits to applied ones.
- D11: Local Postgres via `embedded-postgres`, Docker optional.
- D12: Benford runs per ward on trip-level entries; `roundness` test; `peer` reference for real data.
- D13: Leave-one-ward-out baseline, one-sided; BH at q = 0.01; confidence score is not a probability.
- D14: What the audit catches and what may be claimed; moderate over-reporting NOT reliably caught.
- D15: Banding is a rule-based placeholder (10% / 30% cut-offs are design parameters), labelled.
- D16: Credits in clean-equivalent kg × placeholder quality factors (1.0 / 0.5 / 0.1).
- D17: 28-day hold; flags hold, confirmed flags claw back (only named credits since D34; receipt needed since D33); flag integrity in migration 005.
- D18: Node ↔ Python via subprocess JSON; default demo injection sizes; hints are not "the tampered entries".
- D19: One projector-first dashboard page; simulated demo clock; evidence shown as q.
- D20: Earn-as-you-Sort stub (₹1/credit placeholder, schema-limited) and `npm run demo:rehearse`.
- D21: Thielmann et al. (2025) figures restated per dataset/metric; no "collapses to 24%" headline.
- D22: Alamsyah & Ramdhani (2025) verified; quote "validator collusion or reporting errors".
- D23: Source statuses after citation pass; CPCB Delhi composition figures unverified, unused.
- D24: Photo scan sets a contamination estimate by item count vs declared stream; banding unchanged.
- D25: Change ledger, hooks and CI check for the final-round build (T0).
- D26: Payout split: flat worst-band value + purity premium 40 / 40 / 20 picker / generator / platform; placeholders, simulated.
- D27: Cleanup credits for low-value waste: deck and roadmap only; two ledgers, receipt-gated, never an EPR certificate, no novelty claim.
- D28: Own-history check (window vs ward's own past, in the joint BH): GO on held-out seeds; ×1.5 caught 94% only if wards typically vary ~5% month to month (synthetic); quote the stability condition.
- D29: Own-history check live: 6 past windows seeded, audit = latest 28 days, past sent as daily totals; `pad` demo injection caught by history only; rehearsal step on SYN-W16.
- D30: Stage hardening: checked fast reset (falls back to full reseed), `PHOTO_UPLOAD=off` offline mode, 20 s no-retry vision timeout, dashboard served on :4000, wider rehearsal.
- D31: Gemini (`GEMINI_API_KEY`, default `gemini-3.5-flash-lite`) is the upload vision model, Claude optional; every failure a fast 503 to the samples; 429 pauses calls; saved answers per exact photo; free-tier data may train Google models.
- D32: Hygiene: API on 127.0.0.1; DEMO_TOKEN guards reset/inject/flag/escrow/audit routes, and the MRF-receipt route since D33 (not auth); npm audit fixed; one photo file per lot (migration 010); audit API fixed to the 28-day window.
- D33: Simulated MRF receipt per lot (migration 011): >5% short (placeholder) opens a lot-level flag holding only that lot; tradable needs the receipt; receipt typed in, not a weighbridge.
- D34: Confirm takes `creditIds`: claws back only the named held credits; the rest are released from that flag.
- D35: Every lot writes one trip row to its ward log (migration 012); audit window and demo injection ignore lot rows; beat-2 q unchanged.
- D36: Dashboard polish is CSS + bundled IBM Plex fonts only (no CDN, offline-safe); no behaviour or wording change; honesty labels stay visible.
