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

### L-007 · 2026-12-14 04:50 IST · T12 (prep) · claude/project-thread-1z7adt
- **Files:** `docs/data-sources.md`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** Nine source rows for low-value waste and cleanup credits (5 Verified, 1 Verified consolidated text, 3 Unverified); D27 records that cleanup credits are deck and roadmap only, with the rules any later build or claim must follow; T12 note to include the problem slide.
- **Why:** Sidh chose "deck only for now" on 2026-12-14; slide figures must trace to data-sources.md first (CLAUDE.md).
- **Tests:** Docs only; no code changed. `node .claude/hooks/ledger-check.mjs --base origin/claude/project-thread-k7nqnq` run.
- **Claims affected:** Adds allowed deck wording for the Himalayan Cleanup figures (no percentage until the PDF is read). No change to any existing claim.
- **Verifier:** not run (docs only); run demo-verifier at T13.
- **Reviewed by:** —

### L-008 · 2026-12-14 10:30 IST · T12 (prep), T15 · claude/project-thread-1z7adt
- **Files:** `docs/data-sources.md`, `docs/decisions.md`, `docs/tasklist.md`
- **What:** Himalayan Cleanup 2024 row moved from Unverified to Verified after reading the report PDF, with page-cited figures, the press errors it corrects, and safe deck wording; D27 says to cite the report, not press; T12 note updated; T15 ticked (hostel request sent, per Sidh).
- **Why:** Sidh asked for the report to be found and its exact figures used (2026-12-14); D27; CLAUDE.md rule that slide figures trace to Verified rows.
- **Tests:** Docs only. `node .claude/hooks/ledger-check.mjs --base origin/claude/project-thread-k7nqnq` run.
- **Claims affected:** Allowed deck figures for the problem slide: 75% of plastic items non-recyclable, 77% of food packaging MLP (item counts, 151 sites). DTE's 68.5% "MLP" figure must not be used.
- **Verifier:** not run (docs only); run demo-verifier at T13.
- **Reviewed by:** —

### L-009 · 2026-12-14 10:25 IST · T4 (M2) · claude/project-thread-7ww5du
- **Files:** `audit-engine/chhanni_audit/history.py`, `audit-engine/chhanni_audit/synthetic.py`, `audit-engine/chhanni_audit/pipeline.py`, `audit-engine/chhanni_audit/scoring.py`, `audit-engine/chhanni_audit/run_history_eval.py`, `audit-engine/tests/test_history.py`, `docs/tasklist.md`
- **What:** New `history` check: each ward's audit-window mean daily tonnage vs a forecast from its own 3 most recent preceding 28-day windows, city-wide shift removed, scale from the same forecast replayed on the ward's own past; one-sided; a fifth column in the one joint BH correction. Not applicable (not a test) when the log doesn't reach back, so every existing result is unchanged. Synthetic history generator (`HistoryParams`, `generate_history`, `with_history`); `generate_logs` refactored into `_simulate_window` with the same RNG call order (seed 0 / 2026 / 5000 logs hash-identical before and after). Evaluation script `run_history_eval` with the go / no-go criteria written into its docstring and committed BEFORE the held-out seeds (6000–6099) are run. T15 ticked (Sidh: hostel request sent).
- **Why:** T4 / M2; closes the gap decisions.md D14 names ("compare each ward with its own history" is the stated next step). Builds on D12, D13.
- **Tests:** 15 new tests in `test_history.py` (generator determinism and isolation; window binning; city-wide shift ignored; one-sided; missing history → n/a; no history rows → q-values and test count identical to `history_windows=0`; history rows don't change the other four checks; ×1.5 on SYN-W27 flagged by `history` alone; no false flags on 5 dev seeds under both drift models; persistent inflation invisible). Full engine suite 145 pass. `run_detection --quick` runs. Development look on dev seeds 9200–9219 only.
- **Claims affected:** None yet; claims wait for the held-out result (T5). The backend service still sends only the window's rows (`restrict_window`), so the live demo and `demo:rehearse` are unaffected.
- **Verifier:** Pending (with T5).
- **Reviewed by:** —

### L-010 · 2026-12-14 10:45 IST · T5 (M2) · claude/project-thread-7ww5du
- **Files:** `data/synthetic/synthetic_history_report.json`, `data/synthetic/synthetic_history_report.txt`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** Held-out evaluation of the own-history check (seeds 6000–6099, 100 runs per row): main setting, a drift sweep (±2 / 5 / 10 / 20%, wobble vs random walk), 4 vs 12 history windows, and over-reporting present through the whole history. **Go / no-go: GO** on all three pre-registered criteria (committed in e30d539 before this run): G1 history false flags at most 1 of 4,000 clean-ward audits in the gated settings (0 in main; 1 at drift 0.10 under each model) (≤ 1%), G2 full-audit false flags 1 of 4,000 in main (≤ 1%), G3 single-ward ×1.5 caught 94% (Wilson 95% 87.5–97.2%; ≥ 80%). D28 states what may be claimed; D14 gets a pointer note.
- **Why:** T5 / M2; D14's named gap. Go / no-go date was 16 Dec; recorded 14 Dec.
- **Tests:** `python -m chhanni_audit.run_history_eval` (4 workers) and again with 2 workers into a separate data dir: both files byte-identical (sha256 json ca0f73c0…, txt 0846d1e3…).
- **Claims affected:** New, conditional claim only (D28): ×1.5 caught ~94% **if** genuine ward tonnage typically (1 SD) varies ~5% per 28 days (synthetic assumption, no verified real figure); ~1 in 3 at ~10%; generator shares the check's form (stated in D28); ×1.3 and below not reliable; persistent over-reporting invisible to this check. Not in the live demo yet.
- **Verifier:** see L-011.
- **Reviewed by:** —

### L-011 · 2026-12-14 11:00 IST · T5 (verifier) · claude/project-thread-7ww5du
- **Files:** `docs/decisions.md`, `docs/decisions-index.md`, `docs/change-ledger.md`, `docs/tasklist.md`
- **What:** demo-verifier review of T4/T5: **PASS**, nothing blocking. Applied its four wording fixes: deck line says "this check raised no false flags in 3,900 clean-ward audits" (the full audit had 1, from the existing baseline); exact false-flag counts instead of rounded 0.0%; D28 states the generator shares the check's form and lists what isn't modelled (gradual ramp, ward seasonality, beat changes); "stable to ±5%" reworded as typical (1 SD) variation of ~5%. Noted that D27 lives on PR 3's branch. T5 ticked.
- **Why:** T5 "done when" (verifier passes); D28 accuracy.
- **Tests:** Verifier: 145 engine tests pass; every D28 / L-010 number matched to the report's pooled counts; pre-T4 engine vs new engine give identical q-values and test counts with no history (seeds 2026, 6001); null p-values near-uniform on dev seeds (KS p 0.55–0.76); `run_history_eval.py` unchanged since e30d539. Regeneration with 2 workers: both report files byte-identical.
- **Claims affected:** D28 wording only (more conservative).
- **Verifier:** demo-verifier, 2026-12-14.
- **Reviewed by:** —

### L-012 · 2026-12-14 13:05 IST · T5b (M2 live) · claude/project-thread-7ww5du
- **Files:** `audit-engine/chhanni_audit/history.py`, `audit-engine/chhanni_audit/pipeline.py`, `audit-engine/chhanni_audit/service.py`, `audit-engine/chhanni_audit/tamper.py`, `audit-engine/chhanni_audit/run_history_demo_eval.py`, `audit-engine/tests/test_history.py`, `audit-engine/tests/test_service.py`, `audit-engine/tests/test_service_history.py`, `data/synthetic/synthetic_history_demo_report.json`, `data/synthetic/synthetic_history_demo_report.txt`, `backend/src/syntheticData.js`, `backend/src/auditRun.js`, `backend/src/app.js`, `backend/scripts/seed.js`, `backend/scripts/demo-rehearsal.js`, `backend/test/history.test.js`, `frontend/src/format.js`, `frontend/src/components/WardIntegrity.jsx`, `docs/demo-script.md`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** Own-history check in the live demo.
  - Engine: `audit(history_daily=...)` takes ward-day totals; `window_means` takes counts; the service `generate` accepts `history` and returns the past as columns; `audit` accepts `history_daily`; new `pad` tamper (add mode, spread only, default 0.5).
  - Backend: seed and reset add 6 past windows (inserted after the window); the default audit is the latest 28 days, with the past sent as daily totals; injections only go into the window; `/api/meta` gains `logRange`.
  - Dashboard: check label, ratio note, `pad` option and fine print.
  - Rehearsal: new own-history step on SYN-W16.
  - Run sheet: optional step 6, close line, numbers table (beat-2 q is now ≈ 7 × 10⁻⁴⁶).
  - D29 added; T5b added and ticked.
- **Why:** T5b, a follow-up to T4/T5. D28 said the check wasn't in the live demo. Builds on D12, D17, D18 and D19.
- **Tests:**
  - Engine: 158 pass, 13 new. Daily totals give the same p-values as trip rows; duplicates and bad values are rejected; empty history means no test; `pad` is add-only, adds ~50%, and on seed 2026 is flagged by history only; the default size matches its held-out report.
  - Backend: 105 pass, 5 new in `history.test.js`: ids, meta, default window, `pad` flagged by history alone, `last_day` rejected.
  - `demo:rehearse -- --runs 3` passed with identical results (2,726 rows, 1.63×, q 3.5 × 10⁻⁹; beat 2 q 6.7 × 10⁻⁴⁶).
  - `run_history_demo_eval` regenerated byte-identically with 4 and 2 workers.
  - Dashboard screenshot (`pad` → "1 of 40 wards flagged", history flag with ratio note) showed no page errors.
- **Claims affected:** New demo-only figures, all synthetic and labelled: `pad` caught 94% by history, 0% by the digit tests. The fine print and run sheet repeat D28's conditional claim with its stability condition. Beat 2's q moved from ≈5 to ≈7 × 10⁻⁴⁶ (200 tests, up from 160). D19/D20 keep their historical values; D29 records the change.
- **Verifier:** see L-013.
- **Reviewed by:** —

### L-013 · 2026-12-14 13:20 IST · T5b (verifier) · claude/project-thread-7ww5du
- **Files:** `docs/demo-script.md`, `docs/decisions.md`, `frontend/src/components/WardIntegrity.jsx`, `docs/change-ledger.md`
- **What:** demo-verifier review of T5b: **PASS**, nothing blocking. Applied its wording fixes:
  - "five checks" in the troubleshooting row;
  - the Close line says "in synthetic tests … typically vary about 5%";
  - step 6 says "recent months" instead of "past six months";
  - the menu label reads "copied from its own loads";
  - D29 notes the `periodEnd`-only behaviour and the first-empty-day edge, which the demo can't hit.
- **Why:** T5b "done when" (verifier passes); D28 requires the stability condition every time.
- **Tests:** The verifier reran everything:
  - 158 engine tests and 105 backend tests pass;
  - `demo:rehearse -- --runs 3` gave identical results;
  - `run_history_demo_eval` output matches the committed report;
  - demo DB ids: window 1..147206, past from 147207, no tamper rows after reset.
  - After the label change, the frontend build passes.
- **Claims affected:** Wording only (more conservative).
- **Verifier:** demo-verifier, 2026-12-14.
- **Reviewed by:** —

### L-014 · 2026-12-14 15:35 IST · merge · claude/project-thread-7ww5du
- **Files:** `docs/change-ledger.md`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** Merged PR 3 (D27, L-007, L-008) into this branch before merging PR 4. Both PRs had used ID L-008, so this branch's rows were renumbered L-008..L-012 → L-009..L-013 (ledger and tasklist references updated). Commit messages e30d539, a448704 and a82a3a3 keep the old IDs. Kept both sides of every other conflict (D27 before D28/D29; T15 wording from this branch).
- **Why:** Sidh asked to merge PRs 2, 3 and 4 (2026-12-14).
- **Tests:** Docs only; no code changed by the merge.
- **Claims affected:** None.
- **Verifier:** n/a (merge).
- **Reviewed by:** —

### L-015 · 2026-12-14 16:15 IST · T3 / T11 (M4) · claude/project-thread-rfgo9k
- **Files:** `backend/db/migrations/009_demo_seed_state.sql`, `backend/src/demoReset.js`, `backend/src/syntheticData.js`, `backend/src/auditEngine.js`, `backend/src/app.js`, `backend/src/server.js`, `backend/src/photoScan.js`, `backend/scripts/demo-reset.js`, `backend/scripts/demo-rehearsal.js`, `backend/package.json`, `backend/test/demo-reset.test.js`, `backend/test/offline.test.js`, `frontend/src/App.jsx`, `frontend/src/components/PhotoScan.jsx`, `.env.example`
- **What:**
  - Reset demo is fast and self-checking: it clears demo activity and injected rows, rewinds the trip-row ids, and compares an md5 fingerprint of every ward and seeded row with the one stored at seed time (new table `demo_seed_state`, migration 009). Anything off (no record, other seed, engine code changed, fingerprint differs) falls back to the full reseed. New `npm run demo:reset` (`-- --full`).
  - Offline: `PHOTO_UPLOAD=off` refuses uploads before any model call, and the dashboard greys out the button with "use a sample lot". The vision client now has a 20 s timeout and no retries (was 10 min × 3 attempts), and connection and timeout errors become a 503 that names the samples.
  - `npm start` serves `frontend/dist` on :4000 when built, so the stage needs no Vite server.
  - Rehearsal: preflight (migrations, engine, offline upload refusal), photo-sample step, fast-reset assertion from run 2, live check of the API on :4000, opt-in `--check-upload`.
  - Activity log shows reset mode and time.
- **Why:** T3 (photo scan in the rehearsal, network off) and T11 (M4 rehearsal + offline runbook); decisions.md D30 (new). Builds on D9 (whole-DB reset allowed), D10 (new migration, 001–006 untouched), D24 (samples offline).
- **Tests:**
  - Backend: 115 tests pass (10 new). `demo-reset.test.js`: fast reset after a full demo run takes under 5 s and empties every activity table; the audit, the 144 injected rows (same ids and tonnage) and flag #1 match a full seed; a changed seeded row, a changed engine hash and a non-demo seed each fall back to a full reseed. `offline.test.js`: client options (no retries, timeout ≤ 30 s); refused connection → 503 in < 3 s; silent server → 503 timeout; `PHOTO_UPLOAD=off` refuses without calling the model, `/api/meta` says so, samples still work; built dashboard served with API routes taking precedence.
  - `demo:rehearse -- --runs 3`: PASSED, identical results each run, resets 0.8 / 0.6 / 0.6 s (was about 14 s each); total 34 s.
  - With the network removed (Linux network namespace, only loopback and the Postgres socket): `demo:rehearse -- --runs 2` PASSED; an upload with a dummy key returned 503 "Could not reach the vision model … Use a sample lot instead" in 0.1 s.
  - `--check-upload` without credentials fails with the credentials message, as intended.
  - Dashboard on :4000 (built copy, `PHOTO_UPLOAD=off`) in headless Chromium: "Photo upload off" plus the offline note, Reset logs "Demo reset (fast, 0.7 s)", the Unsorted bin bag sample gives 45%, and no page errors. The only 4xx responses are the expected `/api/audit/latest` 404s before any audit.
  - `npm run build` passes. Engine untouched, so engine tests were not rerun.
- **Claims affected:** None. No new figures; reset times are measured in the cloud container and appear only in docs, not as claims.
- **Verifier:** Not run: T3 and T11 stay `[~]`, not done. Run demo-verifier before ticking T11 (and in T13).
- **Reviewed by:** —

### L-016 · 2026-12-14 16:15 IST · T3 / T11 docs · claude/project-thread-rfgo9k
- **Files:** `docs/decisions.md`, `docs/decisions-index.md`, `docs/demo-script.md`, `docs/tasklist.md`, `README.md`, `CLAUDE.md`
- **What:** D30 entry and index line; run sheet setup now 3 terminals with the night-before build and the `PHOTO_UPLOAD=off` option, a reset note, and four new "if something goes wrong" rows (upload spins, reset stuck, Vite won't start, no internet); README and CLAUDE.md commands; T3 and T11 progress notes.
- **Why:** T11 "offline runbook"; D30.
- **Tests:** Docs only. Every command named in the new rows was run in the cloud container (see L-015).
- **Claims affected:** None.
- **Verifier:** as L-015.
- **Reviewed by:** —

### L-017 · 2026-12-15 13:57 IST · T3 (M1) · claude/project-thread-tj48q2 (stacked on PR 5)
- **Files:** `backend/src/photoScan.js`, `backend/src/app.js`, `backend/scripts/demo-rehearsal.js`, `backend/scripts/run-tests.js`, `backend/test/gemini.test.js`, `frontend/src/components/PhotoScan.jsx`, `.env.example`, `.gitignore`
- **What:**
  - Gemini is the upload vision model when `GEMINI_API_KEY` is set (`VISION_PROVIDER` overrides; Claude path unchanged). Plain `fetch` to REST `generateContent`, default model `gemini-3.5-flash-lite`, JSON schema output, 20 s abort, no retries.
  - Every failure is a 503 that says to use a sample: bad or missing key, 401/403, 429 (then no more calls for Google's retry delay, 60 s default, 5 min cap), other HTTP errors, blocked photo, unreadable answer, no network, timeout.
  - Saved answers: the item list for an exact image (SHA-256 + model + prompt version) is kept in `backend/.vision-cache/` (gitignored), so the same photo re-scans with no network or quota; label says so. Non-waste answers never saved.
  - `/api/meta` and the dashboard name the provider and model; the activity log notes a saved answer. Rehearsal `--check-upload` names provider and model.
  - `npm test` strips vision keys and provider settings from the test environment and turns saved answers off, so a key in `.env` never reaches tests.
- **Why:** T3 (live upload on stage) without Anthropic credit; decisions.md D31 (new). Keeps D2 (no polymer names), D24 (item-count method, unmeasured accuracy) and D30 (fast failure, offline mode).
- **Tests:**
  - TDD: `gemini.test.js` written first and failed (missing exports), then 11/11 pass: provider selection; request URL, key header, image part, schema, abort signal; meta; thought parts skipped and polymer label hidden; 429 → 503 and no second call; bad / missing key; 5xx, blocked, unreadable, non-waste; real fetch to a dead port (< 3 s) and to a silent port with a 500 ms timeout (< 3 s); saved answer reused with the network dead and for another stream; cache off.
  - Full backend suite with `GEMINI_API_KEY` set in the shell: 126/126 pass.
  - `demo:rehearse` with a dummy Gemini key: PASSED; preflight shows "photo upload is ON (gemini, gemini-3.5-flash-lite, timeout 20 s)".
  - `demo:rehearse -- --check-upload` with a dummy key reached Google's live endpoint and failed with the "needs a valid GEMINI_API_KEY" message, as intended; curl to the same endpoint confirms Google answers 400 `API_KEY_INVALID`. A live call with a real key was not run (no key in the cloud session).
  - `npm run build` passes.
- **Claims affected:** None in the deck or UI. Free-tier limits and prices are recorded in D31 as operational facts with their source and date; none are shown in the demo.
- **Verifier:** Not run; T3 stays `[~]` until the live upload passes on the stage laptop.
- **Reviewed by:** —

### L-018 · 2026-12-15 13:57 IST · T3 docs · claude/project-thread-tj48q2
- **Files:** `docs/decisions.md`, `docs/decisions-index.md`, `docs/demo-script.md`, `docs/tasklist.md`, `README.md`
- **What:** D31 entry and index line, pointer from D24; run sheet: morning-of `--check-upload` and pre-upload of stage photos (saved answers), rate-limit row in "if something goes wrong"; README upload line; T3 note.
- **Why:** T3; D31.
- **Tests:** Docs only; the commands named were run in the cloud container (see L-017), except a live upload with a real key.
- **Claims affected:** None.
- **Verifier:** as L-017.
- **Reviewed by:** —

### L-019 · 2026-12-20 18:47 IST · T16 (a) bind to loopback · claude/project-thread-cx8j2w
- **Files:** `backend/src/listen.js`, `backend/src/server.js`, `backend/test/listen.test.js`, `frontend/vite.config.js`
- **What:** The API listens on 127.0.0.1 by default (`HOST` overrides). Binding a non-loopback host without `DEMO_TOKEN` set refuses to start. A bad `PORT` is now an error instead of a silent 4000. The Vite dev proxy points at 127.0.0.1:4000.
- **Why:** T16; decisions.md D32 (new). Weakness review item 8: `listen(port)` with no host exposed reset/inject/flag routes to the whole venue network.
- **Tests:** TDD: `listen.test.js` failed first (module missing), then 4/4 pass. Manual: `npm start` logs `http://127.0.0.1:4000 (this machine only)`; health answers on 127.0.0.1 and `localhost` (curl and Node fetch), refused on the container's own network address; `HOST=0.0.0.0` without a token exits with the D32 message; Vite on :5173 proxies `/api/health` to the API.
- **Claims affected:** None.
- **Verifier:** Not run (hygiene, no phase completion).
- **Reviewed by:** —

### L-020 · 2026-12-20 18:55 IST · T16 (b) operator token · claude/project-thread-cx8j2w
- **Files:** `backend/src/operatorToken.js`, `backend/src/app.js`, `backend/test/operator-token.test.js`, `backend/scripts/run-tests.js`, `backend/scripts/demo-rehearsal.js`, `frontend/src/api.js`, `frontend/src/App.jsx`, `frontend/src/components/OperatorToken.jsx`, `frontend/src/styles.css`, `.env.example`
- **What:**
  - With `DEMO_TOKEN` set (16+ characters, else start-up fails), the routes that change audit or escrow state need it in the `x-demo-token` header: `/api/demo/reset`, `/api/demo/inject`, `/api/flags/:id/{inspect,confirm,clear}`, `/api/escrow/cycle`, `/api/audit/run`. Missing or wrong → 401 before any data is touched. Compared as SHA-256 digests with `timingSafeEqual`.
  - Read routes and the collector routes (quote, scans, lots) stay open. `/api/meta` reports `operatorToken.required`.
  - Dashboard: an "Operator token" box in the header when required; saved in that browser's localStorage and sent on every request.
  - Without `DEMO_TOKEN` the routes stay open, which is acceptable only because of L-019 (loopback bind).
  - `npm test` drops `DEMO_TOKEN` from the environment; the rehearsal sends it and, when set, checks that a reset without it gets 401.
- **Why:** T16; decisions.md D32 (new). Weakness review item 8: no auth on `/api/demo/reset` or flag routes.
- **Tests:** TDD: `operator-token.test.js` failed first (3 of 6), then 6/6 pass. Full backend suite 136/136. `DEMO_TOKEN=… demo:rehearse` PASSED with the new 401 preflight step. Browser (Playwright, built dashboard on :4000 with a token): Reset without token logs "operator token required…", after saving the token Reset runs (fast, 0.5 s) and the token survives a reload; no page errors.
- **Claims affected:** None. Must not be described as authentication or access control beyond a demo token.
- **Verifier:** Not run (hygiene, no phase completion).
- **Reviewed by:** —

### L-021 · 2026-12-20 18:55 IST · T16 (c) npm advisories · claude/project-thread-cx8j2w
- **Files:** `backend/package-lock.json`, `frontend/package-lock.json`
- **What:** `npm audit fix` (no `--force`, no `package.json` changes). Backend: body-parser 2.3.0 → 2.4.0, qs 6.16.0 → 6.17.2 (both under express 5.2.1). Frontend: vite 8.3.2 → 8.4.4 with its rolldown bump; vite 8.4.4 adds a Windows-only optional dependency, `napi-windows-process-start-time` (published by a Vite maintainer).
- **Why:** T16; decisions.md D32. Weakness review item 8: body-parser high, qs moderate, vite high/critical advisories.
- **Tests:** `npm audit` reports 0 vulnerabilities in both. Backend suite 136/136 after the update. `npm run build` passes on vite 8.4.4; the Vite dev server starts and proxies `/api/health`; built dashboard served on :4000; a malformed gzip body to `/api/quote` gets a 400, not a crash.
- **Claims affected:** None.
- **Verifier:** Not run (dependency update).
- **Reviewed by:** —

### L-022 · 2026-12-20 19:05 IST · T16 (d) one photo, one lot · claude/project-thread-cx8j2w
- **Files:** `backend/db/migrations/010_unique_lot_photo.sql`, `backend/src/lots.js`, `backend/src/photoScan.js`, `backend/test/photo-reuse.test.js`
- **What:**
  - Migration 010 (new; 001-009 untouched): `lots.photo_image_sha256`, filled by a trigger from the cited scan (never by the caller), with a partial unique index. Existing lots: the earliest lot per photo gets the hash, later reuse stays NULL, so the migration cannot fail on old data.
  - Uniqueness is per lot, not per scan: an unused photo can still be scanned again, and D31 saved answers still work. Illustrated samples (no hash) are unchanged.
  - Upload checks the hash first and returns 409 "This exact photo already backs lot …" before any model call; `POST /api/lots` maps the index violation to 409.
- **Why:** T16; decisions.md D32. Weakness review item 7: `image_sha256` was not unique, so one clean photo could back many lots via new scans.
- **Tests:** TDD: `photo-reuse.test.js` failed first (2 of 5), then 5/5 pass (reuse via new scan → 409; other photo fine; DB refuses a second lot when the scan check is bypassed; unused photo re-scannable; samples reusable). Full backend suite 141/141. Migration applied to the demo DB; `demo:rehearse` PASSED (10 migrations). Backfill checked on a scratch DB at 009 with two lots sharing a hash: first keeps it, second NULL. Live API: a lot citing a manually inserted scan, then an upload of that exact image → 409 with the lot code (no model key needed, since the check runs first); demo reset afterwards.
- **Claims affected:** Say "the same exact photo file cannot back two lots". Not "photos cannot be reused": a re-saved or re-taken photo has a new hash, and staged photos are not detected.
- **Verifier:** Not run (hygiene, no phase completion).
- **Reviewed by:** —

### L-023 · 2026-12-20 19:12 IST · T16 (e) fixed audit window · claude/project-thread-cx8j2w
- **Files:** `backend/src/app.js`, `backend/test/audit-window.test.js`
- **What:** `POST /api/audit/run` no longer takes `periodStart` / `periodEnd`: any non-null value is a 400 "the audit window is fixed at the latest 28 days (decisions.md D14)…", before the engine runs. `{}` (what the dashboard and rehearsal send) is unchanged. `runAudit()` still accepts a period for tests and offline analysis. The existing bad-date cases in `api.test.js` still get 400, now from the lock.
- **Why:** T16; decisions.md D14 (rates hold for the default 28-day window only; a 5-day window flagged a clean ward) and D32. Weakness review item 13.
- **Tests:** TDD: `audit-window.test.js` failed first, then passes (4 body shapes refused). Full backend suite 142/142; engine suite 158/158 (unchanged code, run for the baseline).
- **Claims affected:** None new; the API now enforces what D14 already required of the demo.
- **Verifier:** Not run (hygiene, no phase completion).
- **Reviewed by:** —

### L-024 · 2026-12-20 19:30 IST · T16 docs · claude/project-thread-cx8j2w
- **Files:** `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`, `docs/demo-script.md`, `README.md`
- **What:** D32 entry and index line; T16 in the Phase 9 list, marked done with what was run; run sheet: operator-token step at setup, a "operator token required" row in "if something goes wrong", an honest "Is this secure?" answer; README line on the loopback bind and token.
- **Why:** T16; D32.
- **Tests:** With all T16 code in place: engine 158/158, backend 142/142, `DEMO_TOKEN=… demo:rehearse -- --runs 3` PASSED (token preflight + both beats + own history, three times). Built dashboard on :4000 with a token, in Chromium (Playwright): token saved, Reset, scan lot, clean audit (none flagged), inject 144 rounded rows into SYN-W27, re-audit flags only SYN-W27 at q = 6.7 × 10⁻⁴⁶; no page errors. Rehearsal then reported the stage API up and the dashboard served.
- **Claims affected:** Adds the "Is this secure?" answer, which states the limits (no accounts or roles, typed-in weights, staged or re-taken photos pass).
- **Verifier:** Not run. Not run on the stage laptop (Windows).
- **Reviewed by:** —

### L-025 · 2026-12-20 19:55 IST · README refresh (weakness-review item 4) · claude/project-thread-56yog1
- **Files:** `README.md`, `docs/change-ledger.md`
- **What:** README brought up to date with main after PR 7: five audit checks (adds own history), fixed 28-day audit window, Gemini as the default vision provider with Claude optional, one photo file per lot, HOST/DEMO_TOKEN rule and "not authentication", Vite proxy to 127.0.0.1:4000, rehearsal flags (`--runs`, `--check-upload`), detection-report flags, Linux/macOS notes, test counts 142 backend / 158 engine (were 115 / 130).
- **Why:** Stale README found in the 15 Dec handover audit; wording follows D14, D28, D29, D31, D32. No new figure.
- **Tests:** Fresh Linux run on main 04ad2e4 (system Postgres 16): engine 158/158, backend 142/142; `db:seed` then `demo:rehearse` PASSED (beat 2 q = 6.7e-46, own history q = 3.5e-9); `frontend npm run build`, `npm start` serves the dashboard on :4000 and logs "listening on http://127.0.0.1:4000 (this machine only)", not reachable on the container's other address; audit run with a period → 400; photo upload with no key → 503 "Use a sample lot" in 0.06 s; `demo:reset` 0.7 s; `run_detection --quick --no-write` completes (18 s). Windows commands not run here.
- **Claims affected:** None new.
- **Verifier:** Not run (docs only, no phase completion).

### L-026 · 2026-12-21 10:30 IST · T17 · claude/project-thread-jn0ufu
- **Files:** `backend/db/migrations/011_mrf_receipts.sql`, `backend/src/mrfReceipts.js`, `backend/src/app.js`, `backend/src/escrow.js`, `backend/src/syntheticData.js`, `backend/test/mrf-receipt.test.js`, `backend/test/escrow.test.js`, `backend/test/api.test.js`, `backend/test/operator-token.test.js`
- **What:** Simulated MRF receipt per lot: immutable `mrf_receipts` table (simulated/synthetic only), `POST /api/lots/:id/mrf-receipt` (operator token), placeholder 5% tolerance in `/api/meta`. A receipt more than 5% short opens a lot-level `mrf_receipt` flag (new `audit_flags.lot_id`, run optional, scope CHECK, integrity trigger re-created to freeze `lot_id`) that holds only that lot. Release to tradable now needs a receipt. `listCredits` returns the receipt and the holding flags' types. Reset clears receipts. Escrow test helper records a matching receipt by default.
- **Why:** T17; weakness review items 1 and 12; D33 (amends D17).
- **Tests:** RED first: new file failed (module missing). Then `mrf-receipt.test.js` 10/10, `escrow.test.js` 16/16, `api.test.js` + `operator-token.test.js` 42/42.
- **Claims affected:** New: "a lot whose MRF receipt is more than 5% under the declared weight is held on its own". Receipt simulated, 5% placeholder; no weighbridge, no collusion check.
- **Verifier:** Not run (see PR).
- **Reviewed by:** —

### L-027 · 2026-12-21 10:40 IST · T18 · claude/project-thread-jn0ufu
- **Files:** `backend/src/escrow.js`, `backend/src/app.js`, `backend/test/escrow.test.js`, `backend/test/api.test.js`
- **What:** `confirmFlag(client, flagId, { creditIds })` and `POST /api/flags/:id/confirm { creditIds }`: claws back only the named credits, each pending/matured and held by this flag, else 400 and nothing changes; missing list is 400; the flag's other credits are released from it. Still one SQL statement.
- **Why:** T18; weakness review items 5 and 11; D34 (amends D17).
- **Tests:** RED first: 5 new escrow tests failed (7 failures incl. updated callers). Then `escrow.test.js` 21/21 (incl. honest credit released, refusals change nothing, lot-level flag claws back only its lot, one-statement check still 1 write); `api.test.js` covers 400 without list / with an unheld credit.
- **Claims affected:** "One fraud claws back every credit in the ward" (weakness review item 11) is no longer true; stage answer in `docs/demo-script.md` updated.
- **Verifier:** Not run (see PR).
- **Reviewed by:** —

### L-028 · 2026-12-21 10:50 IST · T19 · claude/project-thread-jn0ufu
- **Files:** `backend/db/migrations/012_lot_log_entries.sql`, `backend/src/syntheticData.js`, `backend/src/escrow.js`, `backend/test/lot-log.test.js`, `backend/test/demo-reset.test.js`
- **What:** A `BEFORE INSERT` trigger on `lots` writes one `ward_tonnage_logs` row per lot (ward, IST scan date, kg/1000 to 3 dp) and sets `lots.log_entry_id` (NOT NULL, unique; backfilled; caller can't set it; ward/weight/scan time/link fixed). `auditWindow` and the demo injection ignore lot rows. `listCredits` returns `log_entry_id`. Demo-reset test now scans before injecting and expects 145 removed rows (144 + the lot).
- **Why:** T19; weakness review item 1; D35.
- **Tests:** RED first: 3 of 5 in `lot-log.test.js` failed. Then 5/5, incl. 30 × 10 t lots on one day getting a small synthetic ward flagged and their credits held. Injection exclusion: with it removed, `demo-reset.test.js` fails (different draw); with it, 5/5. Beat-2 check script: q = 6.71128 × 10⁻⁴⁶, 79 hints, with and without the beat-1 lot (without the exclusion: 1.0 × 10⁻³⁵, 67 hints).
- **Claims affected:** "The audit checks the lot that earns the credit" is now true in the sense of D35 (lot rows are in the audited log), not as a per-collector audit.
- **Verifier:** Not run (see PR).
- **Reviewed by:** —

### L-029 · 2026-12-21 11:00 IST · T17/T18 dashboard and rehearsal · claude/project-thread-jn0ufu
- **Files:** `frontend/src/App.jsx`, `frontend/src/api.js`, `frontend/src/format.js`, `frontend/src/styles.css`, `frontend/src/components/EscrowLedger.jsx`, `frontend/src/components/LotScanner.jsx`, `frontend/src/components/WardIntegrity.jsx`, `backend/scripts/demo-rehearsal.js`
- **What:** Scanner records a simulated MRF receipt after each scan (default matches; "20% less"; or later), with the placeholder labels from `/api/meta`. Ledger: MRF receipt column (record buttons, result, inspect/confirm/clear for a receipt flag), held reason names the flag type. Ward flag Confirm opens a picker of held credits (nothing pre-ticked) and settles escrow afterwards. Rehearsal: receipts after the scans, a second collector's lot in SYN-W27 held then released, a 20%-short receipt held and clawed back.
- **Why:** T17, T18; D33, D34; D7 beats still the fixed target.
- **Tests:** `npm run build` OK. Built dashboard on :4000 in Chromium (Playwright): reset, scan (matching receipt), scan (20% short → flag #1 on that lot), clean audit, inject, re-audit (SYN-W27 q = 6.7 × 10⁻⁴⁶), confirm picker ticking one credit claws back only it; no page errors. `demo:rehearse` passed.
- **Claims affected:** Run sheet beat 2 step 5 wording; new optional step 6.
- **Verifier:** Not run (see PR).
- **Reviewed by:** —

### L-030 · 2026-12-21 11:05 IST · T17-T19 docs · claude/project-thread-jn0ufu
- **Files:** `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`, `docs/demo-script.md`, `README.md`
- **What:** D33, D34, D35 and index lines; notes on D12 and D17 pointing to them; T17-T19 in Phase 9; run sheet: receipt default, confirm picker wording, optional short-receipt step, two judge answers rewritten; README summary, placeholder list, test counts (158 engine; backend count updated in L-031).
- **Why:** T17-T19; D33-D35.
- **Tests:** Docs only; numbers quoted come from the runs in L-026..L-029.
- **Claims affected:** Judge answers "How does a problem in the ward's log affect this lot's credit?" and new "What stops a collector lying about their own lot's weight?" state the simulated receipt, placeholder tolerance and collusion limit.
- **Verifier:** Not run (see PR).
- **Reviewed by:** —

### L-031 · 2026-12-21 11:25 IST · T17-T19 verifier follow-ups · claude/project-thread-jn0ufu
- **Files:** `backend/src/mrfReceipts.js`, `backend/test/mrf-receipt.test.js`, `docs/demo-script.md`, `docs/decisions-index.md`, `README.md`
- **What:** demo-verifier's non-blocking points: a receipt on a lot whose credit is already tradable or clawed back is refused (409; it would open a flag that holds nothing); boundary-rounding comment corrected; run-sheet step 6 and README no longer say every lot is audited (only lots inside the audit window, and a few lots can't move a ward's statistics); judge answer quotes the tested case (300 t of lots in one small synthetic ward on one day) instead of "gross over-declaration shows as a spike"; index lines for D17 and D32 point to D33/D34; README backend test count 164.
- **Why:** T17-T19; D33, D35; demo-verifier report on a721927.
- **Tests:** `mrf-receipt.test.js` 11/11; full backend suite 164/164; `demo:rehearse` passed.
- **Claims affected:** Narrowed two stage sentences (step 6, judge answer).
- **Verifier:** demo-verifier on a721927: no blocking issues; non-blocking 1-4 and 6 fixed here, 5 (lot flag's ward_id not cross-checked; no effect on holds) left as is.
- **Reviewed by:** —

### L-032 · 2026-12-21 15:35 IST · merge main (PR 8) into T17-T19 · claude/project-thread-jn0ufu
- **Files:** `README.md`, `docs/change-ledger.md`
- **What:** Merged main 7827e8e (PR 8, README refresh, L-025). This branch's rows renumbered L-025..L-030 → L-026..L-031 (their cross-references too). README: kept PR 8's text and added this branch's D33-D35 summary, the MRF-receipt placeholder line, the MRF-receipt route in the token list, and the backend count 164.
- **Why:** Merge order PR 8 → PR 9 → PR 10 (Sidh's go, 21 Dec); D25.
- **Tests:** See the PR 9 merge report: engine, backend and `demo:rehearse` re-run after this merge.
- **Claims affected:** None new.
- **Verifier:** Not run.
- **Reviewed by:** —

### L-033 · 2026-12-21 12:10 IST · T20 dashboard polish · claude/project-thread-5lp1sj
- **Files:** `frontend/src/styles.css`, `frontend/src/main.jsx`, `frontend/package.json`, `frontend/package-lock.json`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** Restyled the dashboard without touching components: IBM Plex Sans/Mono bundled via @fontsource (latin 400-600), mono tabular figures for quantities, graphite neutrals with one green accent, single 6 px chip shape, 4 px spacing grid, sentence-case table headers and labels, weights 400-600, hover/press states, left rule on held/flagged/clawed rows, equal-width columns so the escrow ledger no longer clips, `prefers-reduced-motion` respected. D36, T20.
- **Why:** T20; D36 (D19 one projector-first page, D30 offline stage: fonts are bundled, no CDN).
- **Tests:** `npm run build` OK. Backend 164/164. `demo:rehearse` passed. Built dashboard on :4000 in Chromium (Playwright): reset, photo sample scan, scan into escrow, inject, audit (SYN-W27 flagged, q = 6.7 × 10⁻⁴⁶), reset; before/after screenshots at 1600 and 1280 px; synthetic banner, simulated clock and placeholder tags visible in both.
- **Claims affected:** None (no wording changed).
- **Verifier:** Not run (CSS only).
- **Reviewed by:** —
- **Note:** Numbered L-031 when opened on PR 9's branch; renumbered L-033 after PRs 8 and 9 merged (main 64d9471). Branch re-verified on that main before merge.

### L-034 · 2026-12-21 16:05 IST · T21 CI safety net · claude/project-thread-bn7pxn
- **Files:** `.github/workflows/ci.yml`, `README.md`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** New GitHub Actions workflow `ci` with three parallel jobs on every pull request and push to `main`: audit-engine `pytest` (Python 3.13), backend `npm test` against a `postgres:17-alpine` service with the engine's requirements installed and `AUDIT_ENGINE_PYTHON` set, and the frontend `npm run build`. README names it; D37 and T21 added.
- **Why:** T21; D37 (D25 ledger check stays as it is; D18 engine subprocess; D29/D30 why the rehearsal is not in CI).
- **Tests:** Local, cloud container, same commands as the jobs: engine 158/158 (Python 3.13), backend 164/164 (Postgres 16 locally, 17 in CI), `npm run build` OK. CI result on the pull request: see Note.
- **Claims affected:** None.
- **Verifier:** Not run (CI config and docs only, no app change).
- **Reviewed by:** —
- **Note:** PR 11 first run (head 05eaf5f): all four checks green. engine 158 passed (1 min), backend 164/164 on Postgres 17 (4.5 min incl. installs), dashboard build OK (7 s), ledger OK.

### L-035 · 2026-12-21 17:45 IST · T22 unslop UI pass and feature-check fixes · claude/project-thread-k5g0i3
- **Files:** `frontend/src/App.jsx`, `frontend/src/styles.css`, `frontend/src/api.js`, `frontend/src/components/EscrowLedger.jsx`, `frontend/src/components/WardIntegrity.jsx`, `frontend/src/components/PhotoScan.jsx`, `backend/src/app.js`, `backend/src/photoScan.js`, `backend/test/api.test.js`, `backend/test/history.test.js`, `backend/test/gemini.test.js`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`, `docs/demo-script.md`, `docs/change-ledger.md`
- **What:** Layout: scan and audit side by side (1 : 1.08), escrow ledger and activity full width below, so all nine ledger columns fit at 1100 and 1440 px (scrollWidth = clientWidth, measured); flag cards move to a full-width row under their ward, Result reads "Flagged · N check(s) below"; header clock and Reset share a height; tampering controls on their own row; ledger Ward and Matures no longer wrap; table cell padding 8 px; activity log as a time column plus text. Wording: activity log names each injection kind (pad = "phantom trips copied from the ward's own loads", no longer "fabricated"); upload hint names Gemini when it is the provider and otherwise says no GEMINI_API_KEY is set and Claude needs its own sign-in (`/api/meta` adds `photoUpload.keySet`). `GET /api/audit/latest` returns 204 instead of 404 before the first audit (no console error); test helpers accept an empty 204 body.
- **Why:** T22; D38 (D36 look kept; D31 provider; D29 pad injection; D19 one projector-first page). Feature check screenshots `feature-check/ledger-cut-off-*.png` and `activity-pad-says-fabricated.png`.
- **Tests:** Backend 165/165 (new `visionKeySet` test, reset test expects 204). `npm run build` OK. `demo:rehearse` passed. Built dashboard on :4000 in headless Chromium: reset, three scans (match / 20% short / later), rounded inject into SYN-W27, audit (q = 6.7 × 10⁻⁴⁶), then a pad inject on SYN-W16 with the confirm picker and History row open; no console errors or 4xx; before/after screenshots at 1440 and 1100 px; synthetic banner, simulated clock and placeholder tags visible.
- **Claims affected:** None. Upload hint wording only; no number changed.
- **Verifier:** Not run (UI layout and wording; no audit or claim change).
- **Reviewed by:** —
- **Note:** Numbered T22 / D38 / L-035 because open PR 11 (CI safety net) holds T21 / D37 / L-034; D37 is missing on main until PR 11 merges.

### L-036 · 2026-12-21 21:25 IST · T7/T8 backend · claude/project-thread-mj8398
- **Files:** `backend/db/migrations/013_lot_stream_picker.sql`, `backend/src/lots.js`, `backend/src/escrow.js`, `backend/src/app.js`, `backend/test/lot-label.test.js`
- **What:** Migration 013: `lots.swm_stream` (wet / dry / sanitary / special_care, default dry) and optional `lots.picker_id` (3-32 of A-Z, 0-9, hyphen), both CHECKed; trigger fixes lot_code, stream and picker ID at creation. `submitLot` takes `swmStream`, `pickerId` (trimmed, upper-cased, 400 if bad); the picker ID gets the simulated payout when no `collectorRef` is named. New read-only `GET /api/lots/by-code/:code` (case-insensitive; 400 on a non-code, 404 if unknown) returns the lot's credit, holds and receipt via `listCredits({ lotCode })`; `listCredits` rows now carry stream, picker ID and collector. `/api/meta` lists the streams and the picker-ID and label notes.
- **Why:** T7, T8; D39 (D26 picker = collector; D9 row-level guard; SPEC "Out of scope": no custody trail, no portal linkage).
- **Tests:** RED first: `lot-label.test.js` failed on the missing export. Then 7/7. Full backend suite 171/171 (was 164); 172/172 after merging main (PRs 11, 12).
- **Claims affected:** New D39 wording only: label is a pointer, not custody; picker ID synthetic and unverified.
- **Verifier:** demo-verifier on c45b209: no blocking issues; non-blocking 1, 2, 4-8 fixed in a follow-up commit on this branch (D37/D38 numbering gap resolved by merging main with PRs 11 and 12, PIB row moved to the main table, scanner note "when filled in", T7 heading says synthetic, D26 pointer now T9 only, ledger checked at 1600 px), 3 (re-open the PIB link before submission; the verifier's proxy blocked it) left for Sidh.
- **Reviewed by:** —

### L-037 · 2026-12-21 21:25 IST · T7/T8 dashboard · claude/project-thread-mj8398
- **Files:** `frontend/src/components/LotPage.jsx`, `frontend/src/components/LotScanner.jsx`, `frontend/src/components/EscrowLedger.jsx`, `frontend/src/main.jsx`, `frontend/src/api.js`, `frontend/src/styles.css`, `frontend/package.json`, `frontend/package-lock.json`
- **What:** Scanner: SWM 2026 stream select (default Dry) and Picker ID field (default SYN-WP-0001) with their honesty notes; "Print QR label" link after a scan. Ledger: lot code links to its label page; picker ID (and a non-dry stream) under the code. New `/lot/<code>` page: printable label (QR of the page URL drawn locally with `qrcode` 1.5.4, MIT, bundled; lot code, ward, stream, picker, kg, band, demo-clock date, the "not a custody trail" note) and the lot's current record; lookup by code or pasted URL; Print label prints only the label. Links now use the accent colour (were browser default blue).
- **Why:** T7, T8; D39; D30 (works offline, no CDN); D36 look (same tokens, no new colours).
- **Tests:** `npm run build` OK. Built dashboard on :4000 in Chromium (Playwright, 1440 px): scan, open label from the link, lookup by lower-case pasted URL, unknown code shows the 404 message; no page errors besides the known pre-audit 404 and the deliberate unknown-code 404. QR screenshot decoded with jsQR back to `http://127.0.0.1:4000/lot/LOT-SYN-W27-…`. Print media screenshot and PDF show the label alone.
- **Claims affected:** Payout line now names SYN-WP-0001 by default instead of SYN-COLLECTOR-01 (the API default is unchanged).
- **Verifier:** demo-verifier on c45b209: see L-036.
- **Reviewed by:** —

### L-038 · 2026-12-21 21:25 IST · T8 rehearsal · claude/project-thread-mj8398
- **Files:** `backend/scripts/demo-rehearsal.js`
- **What:** The beat-1 SYN-W27 lot is scanned with stream dry and picker SYN-WP-0001 (as the dashboard sends) and must pay SYN-WP-0001; new step after the targeted clawback: the lot's code resolves via `/api/lots/by-code` to credit #1, clawed back, with its picker and stream and the label note.
- **Why:** T8; D39; D7 beats unchanged (q 6.7 × 10⁻⁴⁶, 144 rows).
- **Tests:** `demo:rehearse -- --runs 3` passed (29 s).
- **Claims affected:** None.
- **Verifier:** demo-verifier on c45b209: see L-036.
- **Reviewed by:** —

### L-039 · 2026-12-21 21:25 IST · T7/T8 docs · claude/project-thread-mj8398
- **Files:** `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`, `docs/data-sources.md`, `docs/demo-script.md`, `README.md`, `docs/change-ledger.md`
- **What:** D39 and its index line; T7, T8 marked done; data-sources row for the PIB SWM Rules 2026 release (stream names only, Verified 2026-12-21; notes it says nothing on picker registration); run sheet optional step 8 (open the clawed-back lot's label) and judge answer "Is the QR label a custody or tracking system?"; README honesty line and backend count 172 (171 before merging main with PR 12).
- **Why:** T7, T8; D39; D25.
- **Tests:** Docs only; figures quoted come from L-036..L-038 runs.
- **Claims affected:** New allowed claim and its limits in D39 "What may be claimed".
- **Verifier:** demo-verifier on c45b209: see L-036.
- **Reviewed by:** —

### L-040 · 2026-12-21 21:50 IST · T25 cleanup credits · claude/project-thread-zp7jls
- **Files:** `backend/db/migrations/014_cleanup_credits.sql`, `backend/src/cleanupCredits.js`, `backend/src/app.js`, `backend/src/syntheticData.js`, `backend/test/cleanup-credits.test.js`, `backend/test/operator-token.test.js`, `frontend/src/components/CleanupCredits.jsx`, `frontend/src/App.jsx`, `frontend/src/api.js`, `frontend/src/styles.css`, `.env.example`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** Cleanup-credit track for low-value waste. Migration 014: `cleanup_lots`, immutable simulated `cleanup_receipts`, `cleanup_credits` with a state trigger (awaiting_receipt → verified | held; held → verified | rejected). Credit = received kg × placeholder factor 1.0, only after a receipt; >5 % short (D33 placeholder) holds it. API `/api/cleanup`, `/api/cleanup/lots`, operator-only `/receipt` and `/resolve`; `/api/meta` `cleanupCredits`. Dashboard panel as the last full-width card (after Activity, so the beats and ledger keep their places) with its own total and honesty labels. Reset truncates the new tables. `CLEANUP_CREDITS=off` hides routes and panel.
- **Why:** T25; D40 (keeps every D27 rule; D9, D32, D33 reused).
- **Tests:** RED first (module missing), then 19 new tests in `cleanup-credits.test.js` + 2 routes added to the operator-token test: backend 183/183 on 0b0aa90, 184/184 after merging main 46538fb (PRs 11, 12). `npm run build` OK. `demo:rehearse -- --runs 3` PASSED before and after that merge, beat 2 still flag #1 roundness, q = 6.7e-46, 144 rows. Built dashboard on :4000 in Chromium at 1280 px: record two lots, one matching and one 20 % short receipt, held → verify; no console errors after the merge.
- **Claims affected:** New wording only (D40 list). No new figures; nothing here may be quoted as a detection rate or a rupee value.
- **Verifier:** Not run.
- **Reviewed by:** —

### L-041 · 2026-12-22 10:15 IST · merge main (PR 14) into T7/T8 · claude/project-thread-mj8398
- **Files:** `README.md`, `docs/change-ledger.md`, `docs/decisions.md`, `docs/decisions-index.md`, `frontend/src/styles.css`
- **What:** Merged main 6bde44e (PR 14, cleanup credits, D40, migration 014, L-040). Conflicts were append-only and kept both sides in number order: ledger L-036..L-039 then L-040, decisions D39 then D40 (and their index lines), styles for the lot page then the cleanup panel. No ID or migration clash (013 here, 014 from main). README backend count 172 → 191.
- **Why:** Merge order PR 14 → PR 15 → PR 13 (Sidh's go, 22 Dec); D25.
- **Tests:** After the merge: engine 158/158, backend 191/191, `npm run build` OK, `demo:rehearse -- --runs 3` PASSED (beat 2 q = 6.7e-46, 144 rows; QR label step and cleanup reset included).
- **Claims affected:** None new.
- **Verifier:** Not run.
- **Reviewed by:** —

### L-042 · 2026-12-21 21:35 IST · T10, T12 · claude/project-thread-stku8j
- **Files:** `docs/data-sources.md`, `docs/tasklist.md`, `docs/change-ledger.md`
- **What:** New data-sources section for the SWM Rules 2026 (PIB PRID 2219676 and 2246814; gazette Rules 10, 35, 36) with verbatim quotes and the deck wording; T10 marked done (pilot one-pager as a Claude Doc); T12 marked in progress (draft final deck v3 in project files).
- **Why:** T10 and T12; the final deck's compliance, scalability and inclusion slides quote bulk-generator thresholds, EBWGR certificate rules and waste-picker registration, which must trace to a Verified row (CLAUDE.md). D26 and D27 wording reused for the payout split and cleanup credits.
- **Tests:** Docs only; no code changed. `node .claude/hooks/ledger-check.mjs` run.
- **Claims affected:** Adds deck claims: bulk generator thresholds (20,000 m², 40,000 L/day, 100 kg/day), in force 1 Apr 2026, notified 27 Jan 2026, only the local body generates EBWGR certificates, valid three years, local bodies register waste pickers. Deck states Chhanni does not issue, price or trade EBWGR certificates.
- **Verifier:** Not run.
- **Reviewed by:** —
- **Note:** First written as L-035; renumbered L-042 on 22 Dec when main was merged in (main already had L-035 for T22 and L-036..L-041 for PRs 14 and 15).

### L-043 · 2026-12-22 13:30 IST · T26 web-app rebuild · claude/project-thread-uzk7c7
- **Files:** `frontend/src/App.jsx`, `frontend/src/router.jsx`, `frontend/src/components/Shell.jsx`, `frontend/src/components/Viewfinder.jsx`, `frontend/src/components/Info.jsx`, `frontend/src/components/OperatorToken.jsx`, `frontend/src/components/LotPage.jsx`, `frontend/src/components/LotScanner.jsx`, `frontend/src/components/PhotoScan.jsx`, `frontend/src/components/WardIntegrity.jsx`, `frontend/src/components/EscrowLedger.jsx`, `frontend/src/components/CleanupCredits.jsx`, `frontend/src/pages/Home.jsx`, `frontend/src/pages/Scan.jsx`, `frontend/src/pages/Audit.jsx`, `frontend/src/pages/Credits.jsx`, `frontend/src/pages/Cleanup.jsx`, `frontend/src/format.js`, `frontend/src/styles.css`, `frontend/package.json`, `frontend/package-lock.json`, `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `docs/deploy.md`, `README.md`, `docs/demo-script.md`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** The one-page dashboard becomes a web app with real URLs: home (pitch, live counts, eight feature cards of a title and one line), Scan (live camera viewfinder with shutter, upload, samples; the photo is scanned straight away through the existing `/api/scan/photo`; ticket with band meter, item tally, lot fields, credit and Issue credit), Audit, Credits, Cleanup. Demo clock removed from the screen (simulated escrow time stays internal; one "Skip past the hold" button; "in N days"). Operator token, reset and activity move into drawers; toasts for feedback. Long honesty wording moves behind info icons next to short visible tags. `LotScanner`, `PhotoScan` removed; `WardIntegrity`, `EscrowLedger`, `CleanupCredits` moved to `pages/`. Adds `lucide-react`. Dockerfile, compose `app` profile and deploy guide.
- **Why:** T26; decisions.md D41 (Sidh's 22 Dec request: real photo scan, less text, no fake clock, website-like, deployable). Supersedes the "full wording on screen" part of D36/D38 and the visible clock of D19.
- **Tests:** `npm run build` passes; frontend `npm audit --omit=dev` 0 vulnerabilities. `demo:rehearse` passed (API unchanged). Playwright with a fake camera: camera starts, shutter captures and scans (503 without a key shows the error panel; a stubbed vision answer renders the ticket); both beats clicked through the new pages: SYN-W01 80 credits tradable, SYN-W27 125 credits held then clawed back by flag #1, q = 6.7 × 10⁻⁴⁶. Deployed-mode start (migrate, seed skipped when seeded, `HOST=0.0.0.0` with `DEMO_TOKEN`): `/scan` deep link 200, guarded route 401. Not run: Docker image build (Docker Hub unreachable from this container), a live Gemini call (no key), backend suite (no backend change).
- **Claims affected:** None added. Every on-screen number still comes from the API or is a labelled placeholder; full honesty wording now one tap away.
- **Verifier:** Not run.
- **Reviewed by:** —

### L-044 · 2026-12-22 13:45 IST · T26 tunnel steps · claude/project-thread-uzk7c7
- **Files:** `docs/deploy.md`
- **What:** Option C: a free Cloudflare quick tunnel to the stage laptop for a live https link (phone camera), as Windows PowerShell commands, with DEMO_TOKEN required, `127.0.0.1` not `localhost`, limits (link changes per restart, 200 concurrent requests, no SLA), QR labels tied to the link, and why Vercel doesn't fit.
- **Why:** T26; decisions.md D41, D32. Sidh asked for a live link reachable from a phone with the backend on the laptop.
- **Tests:** Docs only. Quick-tunnel command and limits checked against Cloudflare's TryCloudflare page (updated 20 Apr 2026). Not run on Windows here.
- **Claims affected:** None.
- **Verifier:** Not run.
- **Reviewed by:** —

### L-045 · 2026-12-22 15:40 IST · T26 phone access · claude/project-thread-uzk7c7
- **Files:** `frontend/src/components/Shell.jsx`, `docs/deploy.md`
- **What:** Operator drawer no longer says a server without a token "only answers this machine" (wrong behind a tunnel); it says anyone with the page can use the buttons and to set DEMO_TOKEN before sharing. Deploy guide adds a phone-troubleshooting list for the tunnel link (127.0.0.1 on the phone, network/DNS, exact https link, in-app browsers, camera permission, token per browser).
- **Why:** T26; decisions.md D41, D32. Sidh reported the tunnel link working on the desktop but not the phone.
- **Tests:** Build passes. Playwright with Pixel 7 and iPhone 13 emulation on the built app: page loads, camera starts, no page or console errors. Real phone and real tunnel not testable here.
- **Claims affected:** None.
- **Verifier:** Not run.
- **Reviewed by:** —

### L-046 · 2026-12-22 16:00 IST · T26 shutter feedback · claude/project-thread-uzk7c7
- **Files:** `frontend/src/components/Viewfinder.jsx`, `docs/deploy.md`
- **What:** The shutter no longer returns silently when the camera has no frame yet or encoding fails; it shows a message. Deploy guide names the "Vision model request failed (400)" symptom of an old checkout.
- **Why:** T26; D41, D31. Sidh reported "clicking it does nothing". Checked in Sidh's own Chrome on the laptop: it runs an old build (no `photoUpload.provider` or `operatorToken` in `/api/meta`, old one-page dashboard) that sends uploads to Claude, which answers 400; the 503 message did show under the upload button.
- **Tests:** Build passes. Reproduced the 400 on the laptop with a generated test image (no real photo sent).
- **Claims affected:** None.
- **Verifier:** Not run.
- **Reviewed by:** —

### L-047 · 2026-12-22 16:45 IST · T26 office review queue · claude/project-thread-uzk7c7
- **Files:** `frontend/src/pages/Scan.jsx`, `frontend/src/pages/Home.jsx`, `frontend/src/pages/Credits.jsx`, `frontend/src/components/Shell.jsx`, `frontend/src/styles.css`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/demo-script.md`, `docs/tasklist.md`
- **What:** Photos page becomes an office review queue: drag-and-drop or choose many photos, tagged with ward and stream, scanned one at a time, each row with its state and estimate, Retry on failure, review ticket with the photo, Issue credit and Next photo. Camera moved to a second tab that adds captures to the queue. Estimates shown as "~N%" with a Wilson 90% range drawn on the band bar and a warning when the range crosses a band. Nav "Scan" renamed "Photos"; home copy updated.
- **Why:** T26; decisions.md D42 (Sidh, 22 Dec: credits are handled in MCD offices; photos of clustered piles can't show every item).
- **Tests:** Build passes. Playwright with a stubbed vision route: four photos dropped at once, scanned in order (one stubbed 503 shows Failed, Retry rescans it), a sample added to the same queue and issued as a credit, Next photo moves on; set-by-hand path still gives 250 → 125 → 25 at 5 / 20 / 45%; no page errors; phone width checked. Backend unchanged since the last `demo:rehearse` pass, so not re-run.
- **Claims affected:** The range is computed from each scan's own counts and is not an accuracy figure; D42 says not to quote it as one.
- **Verifier:** Not run.
- **Reviewed by:** —


### L-050 · 2026-12-22 17:20 IST · T27 · claude/project-thread-aexf9x
- **Files:** `backend/scripts/photo-scan-eval.js`, `backend/test/photo-scan-eval.test.js`, `data/photo-scan-eval/labels.csv`, `data/photo-scan-eval/fetch_images.py`, `.gitignore`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** Photo-scan accuracy test set and harness. 51 web photos labelled by eye (stream, clutter class, contamination %) before any scan, split 30 tuning / 21 held-out. The harness runs the real `scanPhoto` with a Postgres stub and reports the band confusion matrix, contaminated-called-clean count and estimate error, overall and per clutter class. Images are gitignored; `fetch_images.py` re-downloads them from the listed sources.
- **Why:** T27; decisions.md D43 (D24 and D31 left vision accuracy unmeasured). Numbered L-050 / D43 / T27 to stay clear of open PR 16 (L-043..L-047, D41, D42, T26).
- **Tests:** `node --test test/photo-scan-eval.test.js` passes 2/2. The harness was run end to end against a local fake Gemini server (no network, cache off) to check the plumbing; that output was discarded. No real model run yet: no Gemini key in the cloud environment.
- **Claims affected:** None yet. The deck may quote only held-out numbers with the sample size (D43).
- **Verifier:** Not run.
- **Reviewed by:** —

### L-055 · 2026-12-22 19:50 IST · T27 · claude/project-thread-aexf9x
- **Files:** `backend/src/photoScan.js`, `data/photo-scan-eval/RESULTS.md`
- **What:** Round 0 results for the tuning set recorded in RESULTS.md. Round 1 prompt change: sort items by material rather than shape, list minority items, count a closed bin bag as its bag, and no catch-all labels (unknown material goes to "other"). Cut-offs, bands, schema and output format are unchanged. The prompt hash is part of the saved-answer key, so old saved answers are not reused for the new prompt.
- **Why:** T27; decisions.md D43. In round 0 every "contaminated called clean" miss came from mixed glass and plastic counted as one plastic entry, or from catch-all "debris" labels. D24's item-count method is unchanged.
- **Tests:** Round 0 run on Sidh's laptop: 29/30 answered, band right 21/29, 5 contaminated called clean, 0 clean called contaminated, MAE 11.4 points. Backend suite runs in CI (no prompt text is asserted in tests). Round 1 pending.
- **Claims affected:** None. Tuning numbers are not for the deck (D43).
- **Verifier:** Not run.
- **Reviewed by:** —
- **Note:** First pushed as L-051; renumbered L-055 because open PR 18 uses L-051..L-053.

### L-056 · 2026-12-22 20:30 IST · T27 · claude/project-thread-aexf9x
- **Files:** `backend/src/photoScan.js`, `data/photo-scan-eval/RESULTS.md`, `data/photo-scan-eval/results/round0-tuning.json`, `data/photo-scan-eval/results/round1-tuning.json`
- **What:** Round 0 and round 1 result files committed exactly as written on the laptop (SHA-256 checked: 183515c7… and 234daf5e…). Round 1 written up. Round 2 change: Gemini `temperature: 0`, and one prompt line to count only individually visible front items in big piles, the same way for every material. The rule for picking the held-out prompt is written down before round 2.
- **Why:** T27; decisions.md D43. Round 1 cut the mean error from 11.4 to 8.1 points but raised "contaminated called clean" from 5 to 6. Big round totals for the main material and run-to-run drift are the remaining causes.
- **Tests:** Round 1 run on the laptop (numbers above). The existing gemini test checks responseMimeType and the schema only. CI runs the backend suite.
- **Claims affected:** None (tuning set).
- **Verifier:** Not run.
- **Reviewed by:** —

### L-057 · 2026-12-22 20:45 IST · T27 · claude/project-thread-aexf9x
- **Files:** `backend/src/photoScan.js`, `data/photo-scan-eval/RESULTS.md`, `data/photo-scan-eval/results/round2-tuning.json`, `docs/decisions.md`, `docs/tasklist.md`
- **What:** Round 2 result file committed exactly as written on the laptop (SHA-256 3ff05bc8…, 16140 bytes). Round 2 and a 5-photo repeat check written up. `photoScan.js` reverted to `main` (original prompt, no temperature setting) because round 0 wins by the pre-set rule. D43 gets the tuning outcome; T27 status updated.
- **Why:** T27; decisions.md D43. Round 2 raised "contaminated called clean" to 8 and the mean error to 13.0 points; temperature 0 did not make answers repeatable. Product code goes back to what `main` ships so the held-out run measures it.
- **Tests:** Round 2 and repeat check run on the laptop. `photoScan.js` now equals `main`, whose tests pass in CI.
- **Claims affected:** None yet (tuning set). Held-out numbers follow.
- **Verifier:** Not run.
- **Reviewed by:** —

### L-058 · 2026-12-22 21:00 IST · T27 · claude/project-thread-aexf9x
- **Files:** `data/photo-scan-eval/results/final-heldout.json`, `data/photo-scan-eval/RESULTS.md`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** Held-out result file committed exactly as written on the laptop (SHA-256 b515c6eb…, 12640 bytes; band count, misses both ways and MAE recomputed from the per-photo rows). The held-out section is written up with per-clutter-class rows, misses, where the scan stops being reliable, and the wording the deck may use. D43 and its index line record the result. T27 is marked done.
- **Why:** T27; decisions.md D43 and D24 (accuracy was unmeasured). Sidh asked for accuracy by clutter level for MCD office review.
- **Tests:** One held-out run on the laptop: 21 of 21 answered, no Gemini errors. No code changed.
- **Claims affected:** New quotable figure: 14 of 21 bands right on held-out web photos (by-eye labels), always with the sample size and the D24 label.
### L-059 · 2026-12-22 23:55 IST · T29 cleanup credit cap · claude/project-thread-pmr0gn
- **Files:** `backend/db/migrations/015_cleanup_credit_cap.sql`, `backend/src/cleanupCredits.js`, `backend/test/cleanup-credits.test.js`, `frontend/src/components/CleanupCredits.jsx`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** A cleanup credit is now `least(received, collected) × site factor`, so a receipt above the collected weight can't inflate it (10 kg collected + 900 kg receipt gave 900 kg; now 10 kg). The receipt still stores the typed-in weight. Migration 015 replaces the credit trigger function to enforce the capped value (014 untouched). Dashboard: panel text says "never more than was collected", a capped row and its activity line say the credit was capped.
- **Why:** T29; D40 amended 2026-12-22 (bug found in the 22 Dec Theme 4 check). Cap over refuse: keeps the facility's record, D13/D33 one-sided reconciliation unchanged.
- **Tests:** RED first: the changed over-receipt test, the new 10 kg / 900 kg test and the new trigger test failed (3 of 21, credit 41 / 900, no rejection). After the fix: `cleanup-credits.test.js` 21/21, backend 193/193, engine 158/158, `npm run build` OK, `demo:rehearse -- --runs 3` PASSED (beat 2 q = 6.7e-46, 144 rows).
- **Claims affected:** None new; no figures. Deck or script lines saying a cleanup credit counts "the received weight" should add "capped at what was collected".
- **Verifier:** Not run.
- **Reviewed by:** —

### L-060 · 2026-12-23 12:15 IST · T30 photo scan as a spot check, README count · claude/project-thread-hlvt44
- **Files:** `backend/src/photoScan.js`, `backend/src/app.js`, `backend/test/api.test.js`, `frontend/src/components/PhotoScan.jsx`, `frontend/src/styles.css`, `README.md`, `docs/demo-script.md`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** `SPOT_CHECK_LABEL` in `/api/meta` (`placeholders.photoScan.spotCheck`); the scan panel is titled "Spot check by photo", shows that wording, and after a vision-model answer says a dense pile or distant shot is for the person to check and set by hand. README describes the scan the same way and its backend test count goes from 191 to 193 (the count after PR 19). Run sheet Q&A gets the spot-check line and "the MRF receipt checks weight, not quality".
- **Why:** T30; decisions.md D45 (new), building on D24, D33 and the T27 real-photo test (D43, PR 17). Sidh's request of 23 Dec. The wording lives in `/api/meta` so PR 16's Scan page can show the same text.
- **Tests:** New `/api/meta` assertions in `api.test.js` (added to an existing test, so the count stays 193; not run red first). Backend 193/193 (fresh Postgres 16, Linux), `npm run build` OK. No behaviour change, no new figure: the UI quotes no accuracy number.
- **Claims affected:** Deck and narration may quote the 21-photo result only with "21 web photos, labelled by eye" (PR 17 RESULTS.md). Never say the MRF receipt checks quality (D33).
- **Verifier:** Not run.
- **Reviewed by:** —

### L-061 · 2026-12-23 13:20 IST · T27 wording · claude/project-thread-aexf9x
- **Files:** `README.md`, `backend/scripts/photo-scan-eval.js`, `data/photo-scan-eval/RESULTS.md`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/change-ledger.md`
- **What:** The real-photo test is worded everywhere as "21 web photos, labelled by eye" and "a small test, not a validation": RESULTS.md's quotable line, D43's "What may be claimed", D45's context line and the D43 index line. The harness header no longer calls the photos "open-licence" (D43 says their rights are unclear). README points to RESULTS.md with the same wording.
- **Why:** T27; decisions.md D43, D45. Sidh's request of 23 Dec before merging PR 17. No figure changed.
- **Tests:** Wording only. Engine and backend suites and `demo:rehearse` run before merging (numbers in the PR thread).
- **Claims affected:** The 14-of-21 result is quoted only as "21 web photos, labelled by eye", never as a validation.
- **Verifier:** Not run.
- **Reviewed by:** —

### L-062 · 2026-12-23 21:20 IST · T31 dashboard tidy and slide 5 picture · claude/project-thread-wwf4rw
- **Files:** `frontend/src/styles.css`, `frontend/src/format.js`, `frontend/src/components/WardIntegrity.jsx`, `docs/tasklist.md`, `docs/change-ledger.md`
- **What:** Flag-card actions: inspect and clear share one row, the confirm button sits last at full width (capped at 560 px), instead of three buttons wrapping into a ragged stack; the confirm picker keeps confirm and cancel side by side. Demo tampering controls sit in two even rows from 1100 px, so "Inject into log" no longer wraps alone. q in scientific form renders as `6.7 × 10<sup>−46</sup>` (new `qParts` in format.js, `QValue` in WardIntegrity; `aria-label` keeps `fmtQ`'s text), because Unicode superscripts spread out across monospace cells. Ledger headers and the one-line notes under a figure stay on one line. Both beat cards' heads share one height; the spot-check subtitle wraps without an extra gap. The ledger's own lot-flag link buttons are untouched.
- **Why:** T31; decisions.md D36 (CSS-level polish, no behaviour or wording change), D38 layout kept. Sidh, 23 Dec: the UI graphics and the deck picture looked sloppy.
- **Tests:** 158 engine, 195/195 backend, frontend build, `demo:rehearse` passed (cloud container, PHOTO_UPLOAD=off). Screenshots at 1440 and 1100 px before and after, in project files `ui-polish/`.
- **Claims affected:** None. Same values and wording; slide 5 picture refreshed from the same synthetic beat-2 run (seed 2026, 1 of 40 wards flagged, q = 6.7 × 10⁻⁴⁶).
- **Verifier:** Not run.
- **Reviewed by:** —

### L-064 · 2026-12-26 02:25 IST · T33 random spot check and stage safeguards · claude/project-thread-tet1m5
- **Files:** `backend/db/migrations/017_spot_checks.sql`, `backend/src/spotChecks.js`, `backend/src/server.js`, `backend/src/lots.js`, `backend/src/escrow.js`, `backend/src/app.js`, `backend/src/errors.js`, `backend/src/syntheticData.js`, `backend/scripts/run-tests.js`, `backend/scripts/demo-rehearsal.js`, `backend/test/spot-check.test.js`, `backend/test/demo-reset.test.js`, `backend/test/lot-log.test.js`, `frontend/src/App.jsx`, `frontend/src/api.js`, `frontend/src/format.js`, `frontend/src/styles.css`, `frontend/src/components/EscrowLedger.jsx`, `frontend/src/components/LotScanner.jsx`, `frontend/src/components/WardIntegrity.jsx`
- **What:** (1) D47 random spot check: a lot without a photo is drawn at a placeholder 1-in-5 rate (`SPOT_CHECK_RATE`) from SHA-256 of its random lot code; the draw and rate are stored and fixed (migration 017). A drawn lot's credit can't become tradable until `POST /api/lots/:id/spot-check` (operator token) records the simulated inspector's estimate; a worse band opens a lot-level `spot_check` flag holding that lot alone. `/api/meta` `placeholders.lotSpotCheck`; ledger column "MRF receipt" becomes "Lot checks" with the spot-check state and buttons; scanner option "Simulated spot check, if drawn" (default: inspector agrees). (2) D46: `POST /api/lots` returns 409 with `duplicateOf` for an identical no-photo lot within 10 minutes unless `confirmDuplicate`; the scanner offers "It's a different lot: scan anyway". The confirm button stays disabled with credits held and none ticked. Test runner sets `SPOT_CHECK_RATE=0`; rehearsal records an agreeing check for drawn lots and adds two steps (worse spot check holds one lot; duplicate refused). `lot-log.test.js` now marks its 30 identical over-declared lots as different lots.
- **Why:** T33; decisions.md D46, D47 (new). Sidh, 25 Dec: finish the remaining items and add a feature that makes the process more acceptable in real use. Open items from the 22 Dec readiness check (duplicate lots, confirm with 0 ticked).
- **Tests:** 9 new tests in `spot-check.test.js` (passed first run, not run red first; the gate test asserts "matured, not tradable" before the check). Backend 204/204, engine 158/158 (engine unchanged since its run on a195d07 this session), `npm run build` OK, `demo:rehearse -- --runs 3` passed with PHOTO_UPLOAD=off (beat-2 flag #1 and q unchanged; 1 lot drawn per run). Browser check at 1440 and 1100 px: ledger table needs no sideways scroll (scrollWidth = clientWidth), confirm disabled with 0 ticked, duplicate button shown. Screenshots in project files `final-fixes-25dec/`. Cloud container, Postgres 16.
- **Claims affected:** May say "1 in 5 lots, drawn at random, is checked for contamination before its credit can trade; placeholder rate, simulated check" (D47). The 89% figure is arithmetic (1 − 0.8¹⁰), never a measured detection rate. D45's "contamination is not re-checked anywhere" is amended.
- **Verifier:** demo-verifier (read-only, 26 Dec): no blocking issues. Fixed after it: a bad `SPOT_CHECK_RATE` now stops the server at start and fails the rehearsal preflight (`server.js`, new preflight step; server start checked with 0.2 and with 2); the ledger's "heavy" button uses the shared `SPOT_HEAVY_PCT`; D47 notes the gate is in the release query like D33's, and that a collector learns a lot was drawn; README wording tied to a new D48. Rehearsal re-run once after the fixes: passed.
- **Reviewed by:** —

### L-065 · 2026-12-26 02:30 IST · T33 wording · claude/project-thread-tet1m5
- **Files:** `README.md`, `docs/demo-script.md`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`
- **What:** README: spot check and duplicate guard, MRF receipt is weight only, lots graded as handed over (households not assumed to segregate), premium funder not agreed, MCD gains avoided disposal cost and auditable data, not revenue, credits are not EPR/EBWGR/RDF certificates and nothing is tokenised; backend test count 204. Demo script: "Lot checks" column name, spot-check default on scan, optional spot-check line, three Q&A answers. D45 amended line, D46/D47/D48 entries and index lines, T33 in the tasklist.
- **Why:** T33; D45, D46, D47, D48 (new: pitch wording guardrails), D26 (funder unconfirmed). Coordinator's wording list from Sidh's 25 Dec request.
- **Tests:** Wording only; same runs as L-064.
- **Claims affected:** As L-064. Deck v7 (project files, not in the repo) carries the same wording.
### L-066 · 2026-12-26 02:45 IST · T34 buyer view and audit evidence summary · claude/project-thread-x2v08x
- **Files:** `backend/db/migrations/018_market_reservations.sql`, `backend/src/market.js`, `backend/src/app.js`, `backend/src/syntheticData.js`, `backend/test/market.test.js`, `backend/scripts/demo-rehearsal.js`, `frontend/src/components/BuyerView.jsx`, `frontend/src/components/EvidencePage.jsx`, `frontend/src/App.jsx`, `frontend/src/main.jsx`, `frontend/src/api.js`, `frontend/src/styles.css`, `.env.example`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/demo-script.md`, `docs/tasklist.md`
- **What:** New "Buyer view" panel under the activity log lists only tradable credits (lot, ward, stream, band, declared and MRF-received kg, credits, releasing audit run and ward score) and counts the rest as not offered. A synthetic buyer (bulk generator, recycler or producer; ID `SYN-BUYER-` + 4-6 digits) can reserve a lot, mark it bought or cancel: migration 018 `market_reservations` with a trigger that refuses non-tradable credits, edits other than reserved → purchased | cancelled, and deletes; one live reservation per credit. Buying writes no payout and leaves the credit tradable. `/evidence/<lot code>` is a printable audit evidence summary (lot, simulated receipt, audit run and window, every covering flag, credit history, buyer) headed "Not a certificate". Routes `GET /api/market`, `GET /api/market/evidence/:code`, `POST /api/market/reservations`, `.../:id/purchase`, `.../:id/cancel`; `/api/meta` `market`; `MARKET_VIEW=off` removes them and the panel. Reset truncates the new table. Rehearsal step: only the tradable lots are offered, a bulk generator reserves and buys one, a clawed-back lot gets no summary (409). Demo script: optional step 9 and a "who pays" answer.
- **Why:** T34; decisions.md D49 (new), with D9 (tradable stays terminal), D16, D17, D32, D33. Sidh, 25 Dec: one more feature to make the process "acceptable and reasonable"; the buyer side is the weakest Theme 4 point. Certificate wording from docs/data-sources.md (SWM Rules 2026 Rule 10(1); PWM Rules Sch. II para 11.5, both Verified).
- **Tests:** 12 new tests in `market.test.js` (written first, failed on the missing module); 207/207 backend; frontend build; `demo:rehearse` passed (cloud container, Postgres 16, beat 2 q = 6.7 × 10⁻⁴⁶, 144 rows, unchanged). Dashboard checked in Chromium at 1440 and 1100 px: buyer table fits without sideways scroll, no console errors; evidence page checked on screen and in print media. Screenshots in project files `buyer-view/`.
- **Claims affected:** Adds D49 wording only. No price, no ₹ figure, no buyer demand, no EBWGR or EPR compliance claimed; every value synthetic or simulated.
- **Verifier:** Not run.
- **Reviewed by:** —

### L-067 · 2026-12-26 02:55 IST · T34 merge of main (PR 24) and renumber · claude/project-thread-x2v08x
- **Files:** `backend/src/market.js`, `backend/src/syntheticData.js`, `backend/test/market.test.js`, `frontend/src/components/EvidencePage.jsx`, `backend/db/migrations/018_market_reservations.sql`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`, `docs/demo-script.md`, `frontend/src/styles.css`
- **What:** PR 24 took D46-D48, T33, L-064/L-065 and migration 017, so the buyer view is now D49, T34, L-066 and migration 018 (file renamed; it was never on main). Merged main: conflicts were appends in the docs and CSS, kept both; `ACTIVITY_TABLES` keeps both `market_reservations` and `spot_checks`. The evidence summary now also shows the lot's random spot check (D47): not drawn, or what the simulated check found; the ward-check list leaves out the per-lot spot check.
- **Why:** T34; D49, D47. Sidh's go (25 Dec) to merge after PR 24.
- **Tests:** after the merge: 216/216 backend, frontend build, `demo:rehearse` passed (beat 2 q = 6.7 × 10⁻⁴⁶; buyer, spot-check and duplicate steps all pass). Local demo DB rebuilt with `db:reset` + `db:seed` because it had the old 017 file applied.
- **Claims affected:** None beyond D49.

### L-068 · 2026-12-27 03:00 IST · T26 home card wording · claude/project-thread-uzk7c7
- **Files:** `frontend/src/pages/Home.jsx`, `docs/change-ledger.md`
- **What:** Two home feature cards reworded. Photo review: "Upload ward photos in bulk; each gets a contamination estimate." becomes "A spot check from ward photos; dense piles and distant shots go to a person." Ward audit: "Five statistical checks catch padded or invented trip logs." becomes "Five statistical checks look for rounded, invented or inflated trip logs."
- **Why:** T26; D45 (the photo scan is a spot check, not a measurement; dense and distant photos go to a person), D14 and D28 (moderate inflation is caught only when wards are stable, so "catch padded" overclaimed), D48 (understate). Numbered L-068 because main already uses up to L-067.
- **Tests:** `npm run build` (frontend) passes; text-only change, no logic touched.
- **Claims affected:** Home page now claims less: no unconditional "catch", and the photo estimate is a spot check.
- **Verifier:** Not run.
- **Reviewed by:** —

### L-069 · 2026-12-27 03:40 IST · T26 merge of main into the web-app branch · claude/project-thread-uzk7c7
- **Files:** `frontend/src/App.jsx`, `frontend/src/pages/Scan.jsx`, `frontend/src/pages/Credits.jsx`, `frontend/src/pages/Audit.jsx`, `frontend/src/pages/Cleanup.jsx`, `frontend/src/pages/Market.jsx`, `frontend/src/pages/Home.jsx`, `frontend/src/components/Shell.jsx`, `frontend/src/components/EvidencePage.jsx`, `frontend/src/styles.css`, `frontend/src/components/BuyerView.jsx` (removed), `frontend/src/components/EscrowLedger.jsx` (removed), `frontend/src/components/LotScanner.jsx` (removed), `frontend/src/components/PhotoScan.jsx` (removed), `frontend/src/components/WardIntegrity.jsx` (removed), `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`, `docs/demo-script.md`, `docs/change-ledger.md`
- **What:** Merged main 618e260 (PRs 17, 19-21, 23, 24) into PR 16's branch. Main's UI changes were made in the old one-page components, which this branch had replaced, so they are carried into the new pages: Photos ticket gets the D45 spot-check tag and dense-pile hint, the D46 "issue anyway" button on a duplicate-lot 409, and the D47 "Spot check, if drawn" choice (recorded right after issue when the lot is drawn); Credits' receipt column becomes **Lot checks** with the spot-check cell and lot-flag actions; Audit's confirm needs a tick (D46) and q gets a real superscript (T31); Cleanup shows the D40 cap; the D49 buyer view becomes a `/market` page ("Buyers" in the nav and a home card, hidden with `MARKET_VIEW=off`); the evidence page labels its dates "simulated date" instead of "demo clock" (D41). Old components removed. Docs: D41/D42 kept with main's D43-D49, index, tasklist and run sheet merged (run sheet uses the new page wording). No ID clashes: main left L-043..L-049 and D41/D42 free, and this branch has no migration.
- **Why:** T26; D41 amended (merge note), D45, D46, D47, D49. Coordinator asked to make PR 16 mergeable with main.
- **Tests:** Engine pytest 158 passed; backend `npm test` 216 passed (Postgres 16 in the cloud container); frontend build passes; `demo:rehearse` passed (beat-2 q = 6.7e-46). Playwright on the built app at 1440 and 1100 px: home shows nine cards incl. Buyers and Cleanup; hand-set lot issued, the same lot again gives the duplicate 409 and "issue anyway" issues it; drawn lots recorded "Spot check: Clean" in Lot checks; inject + audit, confirm disabled until a credit is ticked with the hint; after the hold a clean SYN-W01 lot is listed on Buyers, reserved, marked bought, and its evidence page renders. No page errors.
- **Claims affected:** None added; the home audit card says "look for" (L-068) and the buyer card says "simulated, no price".
- **Verifier:** Not run.
- **Reviewed by:** —

### L-071 · 2026-12-28 22:20 IST · T36 · claude/project-thread-fafv65
- **Files:** `frontend/src/components/PageHead.jsx` (new), `frontend/src/pages/Home.jsx`, `frontend/src/pages/Scan.jsx`, `frontend/src/pages/Audit.jsx`, `frontend/src/pages/Credits.jsx`, `frontend/src/pages/Market.jsx`, `frontend/src/pages/Cleanup.jsx`, `frontend/src/components/Shell.jsx`, `frontend/src/components/LotPage.jsx`, `frontend/src/components/EvidencePage.jsx`, `frontend/src/format.js`, `frontend/src/styles.css`, `frontend/public/samples/bottle-bale.svg`, `frontend/public/samples/cardboard.svg`, `frontend/public/samples/household-dry.svg`, `frontend/public/samples/mixed-bin.svg`, `docs/screenshots/t36/home-1440.jpg`, `docs/screenshots/t36/scan-1440.jpg`, `docs/screenshots/t36/audit-1440.jpg`, `docs/screenshots/t36/credits-1440.jpg`, `docs/screenshots/t36/home-phone.jpg`, `docs/screenshots/t36/scan-phone.jpg`, `docs/decisions.md`, `docs/decisions-index.md`, `docs/tasklist.md`, `docs/change-ledger.md`
- **What:** Frontend-only pass. Each page header names its step in a lot's path and where it happens (Step 1 of 4, MCD ward office, and so on); honesty tags sit in a row under the line instead of floating at the header edge. Home's nine equal feature cards become "How a lot moves", the same titles and lines grouped by step, cleanup as a separate track. Sample SVG captions moved out of the images into page text ("Illustration, not a photo"), plus a tag on the home picture. A missing-key upload failure says scanning is not set up and points to samples / set by hand, server text behind the info icon. Synthetic-data line in sentence case, API notice behind an info icon in the footer. "Hold over" → "Hold ended". Solid top bar; plain numbered steps on the Photos intro panel. Before/after screenshots in `docs/screenshots/t36/`.
- **Why:** T36; D50 (Sidh 28 Dec: backend frozen, test every feature, make the frontend not look AI-built and explain where it is used). D24, D41, D45, D49 wording kept in meaning.
- **Tests:** `npm run build` passes. Playwright drove all 22 feature checks through the rebuilt dashboard (sample scan, issue + payout, set by hand, spot-check draw, duplicate guard, short receipt, no-key upload, camera, QR label, audit round + pad, hold, confirm tick, targeted clawback, skip hold, buyer reserve/buy, evidence, cleanup): all pass, same as on main. Screens checked at 1440, 1100 and iPhone 13. No backend file changed: backend `npm test` 216/216 and `demo:rehearse` passed on this container before the pass. Report: project files `feature-test-28dec/REPORT.md`.
- **Claims affected:** None added. The audit step names "latest 28 days" (already the audit window, D32) and the escrow step shows the hold from `/api/meta` labelled placeholder.
- **Verifier:** Not run.
- **Reviewed by:** —
