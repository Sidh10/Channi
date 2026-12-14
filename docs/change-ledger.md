# Change ledger

One row per change, newest last (decisions.md D25). Name every changed file in backticks: `node .claude/hooks/ledger-check.mjs` and the `change-ledger` CI check fail while a changed file has no row. Times are IST. Review this file instead of the diff, and open the diff only where a row looks wrong.

Row format: **ID · time · task · branch** — then Files / What / Why / Tests / Claims affected / Verifier / Reviewed by.

---

### L-001 · 2026-12-14 03:50 IST · T2 · feat/photo-scan (PR 1, recorded after the fact)
- **Files:** `.env.example`, `README.md`, `backend/db/migrations/007_photo_scans.sql`, `backend/package.json`, `backend/package-lock.json`, `backend/src/app.js`, `backend/src/escrow.js`, `backend/src/lots.js`, `backend/src/photoScan.js`, `backend/src/syntheticData.js`, `backend/test/api.test.js`, `backend/test/photo-scan.test.js`, `docs/SPEC.md`, `docs/decisions.md`, `docs/demo-script.md`, `docs/tasklist.md`, `frontend/public/samples/bottle-bale.svg`, `frontend/public/samples/cardboard.svg`, `frontend/public/samples/household-dry.svg`, `frontend/public/samples/mixed-bin.svg`, `frontend/src/api.js`, `frontend/src/components/EscrowLedger.jsx`, `frontend/src/components/LotScanner.jsx`, `frontend/src/components/PhotoScan.jsx`, `frontend/src/styles.css`
- **What:** Photo scan (M1): four offline sample lots and a Claude vision upload set the contamination estimate by item count vs declared stream; migration 007 stores scans; dashboard scan panel.
- **Why:** M1 / Phase 8; decisions.md D24. Concept note promised a scan step; banding and pricing unchanged (D15, D16).
- **Tests:** Stage test on a fresh Linux clone (Postgres 16): 130 engine + 95 backend tests pass; `demo:rehearse` passes; all four samples return 2.63 / 5 / 15 / 45 % as listed; upload without credentials returns 503 with "use a sample"; a lot created from scan #4 is banded heavily contaminated; dashboard renders the scan with no page errors.
- **Claims affected:** Adds D24 wording only. Vision accuracy unmeasured; never quote one.
- **Verifier:** demo-verifier passed on PR 1 (fixes applied in commit 601e787).
- **Reviewed by:** —

### L-002 · 2026-12-14 03:57 IST · T0 · claude/project-thread-k7nqnq
- **Files:** `docs/change-ledger.md`, `.claude/hooks/ledger-check.mjs`, `.claude/hooks/edit-log.mjs`, `.claude/settings.json`, `.github/workflows/change-ledger.yml`, `.gitignore`
- **What:** Change ledger, Stop hook and CI check that fail while a changed file has no row; PostToolUse raw edit log (gitignored); deny rules for pushes to main, force push, `.env` and migrations 001-006; Ponytail plugin enabled in project settings.
- **Why:** T0; decisions.md D25 (D10 for the migration rule).
- **Tests:** `ledger-check.mjs` run with rows missing listed all 32 changed files and exited 1; after this ledger it exits 0. Stop-hook mode checked with piped JSON (blocks once, allows when `stop_hook_active`).
- **Claims affected:** None.
- **Verifier:** n/a (tooling).
- **Reviewed by:** —

### L-003 · 2026-12-14 03:58 IST · T0 · claude/project-thread-k7nqnq
- **Files:** `CLAUDE.md`, `docs/decisions-index.md`, `docs/decisions.md`
- **What:** CLAUDE.md now imports a one-line-per-decision index instead of the full decisions log, and points to the ledger rules; D25 added.
- **Why:** T0; cuts about 35 KB of context from every session (plan: "bigger saving than Graphify").
- **Tests:** n/a (docs).
- **Claims affected:** None; the full log stays authoritative.
- **Verifier:** n/a.
- **Reviewed by:** —

### L-004 · 2026-12-14 04:00 IST · T1–T15 setup · claude/project-thread-k7nqnq
- **Files:** `docs/tasklist.md`
- **What:** Added Phase 9 (final round) with tasks T0–T15 and their "done when" checks; ticked T0 and the cloud half of T1/T3.
- **Why:** Plan doc task list; every loop reads one list.
- **Tests:** n/a (docs).
- **Claims affected:** None.
- **Verifier:** n/a.
- **Reviewed by:** —

### L-005 · 2026-12-14 03:59 IST · T6 (M3) · claude/project-thread-k7nqnq
- **Files:** `backend/db/migrations/008_payout_split.sql`, `backend/src/payouts.js`, `backend/src/lots.js`, `backend/src/app.js`, `backend/src/syntheticData.js`, `backend/test/payouts.test.js`, `backend/test/api.test.js`, `backend/test/photo-scan.test.js`, `frontend/src/components/LotScanner.jsx`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/demo-script.md`, `README.md`, `docs/tasklist.md`
- **What:** Each simulated payout is split into a flat part (worst-band value, to the collector) and a purity premium shared 40% picker / 40% generator / 20% platform; stored as four immutable `stub_payout_shares` rows that must sum to the payout at commit; split shown under the Earn-as-you-Sort receipt with its placeholder label; `/api/meta` exposes the split; TRUNCATE lists include the new table; narration and FAQ line added.
- **Why:** T6 / M3 (circularity and inclusion); decisions.md D26, building on D4, D16, D20.
- **Tests:** 100 backend tests pass (5 new: no premium for heavily contaminated, clean 25 / 90 / 90 / 45, sums exact across 6 weights, stored shares, DB rejects edits / deletes / non-simulated status / shares that don't sum). `demo:rehearse` passes (payout totals unchanged). Dashboard: Household dry waste sample, 250 kg → ₹125.00 = flat ₹25.00 + premium ₹100.00 (₹40 / ₹40 / ₹20), no page errors.
- **Claims affected:** New placeholder figures (40 / 40 / 20 split, worst-band floor), labelled as design parameters wherever shown. Not statutory, CPCB or EBWGR rates. No new data-sources.md figure.
- **Verifier:** Pending (run demo-verifier before Phase 9 sign-off).
- **Reviewed by:** —

### L-006 · 2026-12-14 04:03 IST · T2 · claude/project-thread-k7nqnq
- **Files:** `docs/tasklist.md`
- **What:** Ticked T2: PR 1 squash-merged to main (ead7277) with Sidh's OK; this branch merged main with the "ours" strategy because ead7277's tree is identical to 601e787, which this branch already contained.
- **Why:** T2; decisions.md D24 (photo scan) now on main.
- **Tests:** `git diff origin/main` equals this branch's own T0/T6 changes (21 files), nothing from PR 1 duplicated or lost.
- **Claims affected:** None.
- **Verifier:** n/a.
- **Reviewed by:** —

### L-008 · 2026-12-14 10:25 IST · T4 (M2) · claude/project-thread-7ww5du
- **Files:** `audit-engine/chhanni_audit/history.py`, `audit-engine/chhanni_audit/synthetic.py`, `audit-engine/chhanni_audit/pipeline.py`, `audit-engine/chhanni_audit/scoring.py`, `audit-engine/chhanni_audit/run_history_eval.py`, `audit-engine/tests/test_history.py`, `docs/tasklist.md`
- **What:** New `history` check: each ward's audit-window mean daily tonnage vs a forecast from its own 3 most recent preceding 28-day windows, city-wide shift removed, scale from the same forecast replayed on the ward's own past; one-sided; a fifth column in the one joint BH correction. Not applicable (not a test) when the log doesn't reach back, so every existing result is unchanged. Synthetic history generator (`HistoryParams`, `generate_history`, `with_history`); `generate_logs` refactored into `_simulate_window` with the same RNG call order (seed 0 / 2026 / 5000 logs hash-identical before and after). Evaluation script `run_history_eval` with the go / no-go criteria written into its docstring and committed BEFORE the held-out seeds (6000–6099) are run. T15 ticked (Sidh: hostel request sent).
- **Why:** T4 / M2; closes the gap decisions.md D14 names ("compare each ward with its own history" is the stated next step). Builds on D12, D13.
- **Tests:** 15 new tests in `test_history.py` (generator determinism and isolation; window binning; city-wide shift ignored; one-sided; missing history → n/a; no history rows → q-values and test count identical to `history_windows=0`; history rows don't change the other four checks; ×1.5 on SYN-W27 flagged by `history` alone; no false flags on 5 dev seeds under both drift models; persistent inflation invisible). Full engine suite 145 pass. `run_detection --quick` runs. Development look on dev seeds 9200–9219 only.
- **Claims affected:** None yet; claims wait for the held-out result (T5). The backend service still sends only the window's rows (`restrict_window`), so the live demo and `demo:rehearse` are unaffected.
- **Verifier:** Pending (with T5).
- **Reviewed by:** —
