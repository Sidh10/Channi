# Build Tasklist — Chhanni Demo

Status legend: `[ ]` todo, `[~]` in progress, `[x]` done. This file is the source of truth for where the build stands — read it before planning any session, and keep it updated as work completes.

## Phase 0 — Setup
- [x] Scaffold repo structure (`frontend/`, `backend/`, `audit-engine/`, `data/`)
- [x] Postgres schema: wards, lots, credits (with escrow state), audit_flags — plus ward_tonnage_logs, audit_runs, ward_audit_scores, credit_events; escrow rules enforced by DB triggers (decisions.md D9), 16 schema/health tests in `backend/test/`
- [x] Local Postgres setup (docker-compose or equivalent) — `npm run db:start` (embedded Postgres 17, decisions.md D11); `docker-compose.yml` kept as alternative
- Phase 0 verified by `demo-verifier` (one D9 integrity gap found and fixed, re-verified)

## Phase 1 — Statistical audit engine (core differentiator — build this first)
- [x] Synthetic ward tonnage generator, calibrated to CRDT aggregate figures where possible — 40 synthetic wards, trip-level entries, city total calibrated to 11,862 TPD (only verified figure used)
- [x] Tampering injector (rounded/fabricated entries) for the test dataset — rounding, fabrication, inflation; targeted single-ward injection for the demo
- [x] Benford's Law test implementation (leading-digit chi-square / D*) — per ward on trip entries (D12), plus `roundness` digit test
- [x] Socio-economic baseline model (population/income/sanitation → expected generation) — leave-one-ward-out robust fit, one-sided (D13)
- [x] Reproducible script: run both checks, report detection rate on the tampered set — `python -m chhanni_audit.run_detection`, 30+ seeds, byte-identical reruns; results and claim limits in D14 (moderate inflation NOT reliably detected)
- [x] Once real public data is tried, record the result in `docs/data-sources.md` — CPCB state-wise tables 2019-22: conforms to Benford, weak test (n=36, ~60% power); no public ward-level series found
- Phase 1 verified by `demo-verifier` (all numbers reproduced byte-identically; 5 doc-wording fixes applied). 82 audit-engine tests pass.

## Phase 2 — Contamination banding
- [x] Decide: rule-based placeholder vs simple trained model on a public dataset (time-box this) — rule-based placeholder (D15)
- [x] 3-band classifier (clean / mixed / heavily contaminated) — `backend/src/banding.js`, placeholder cut-offs 10% / 30% (design parameters, not a standard)
- [x] Mock/real source label attached to every classifier result and stored in `lots.band_source` (+ input % in `lots.contamination_pct`, required by migration 003). Rendering it in the UI is carried to Phase 5 and saying it in the demo narration to Phase 6 (both since done). *(Original wording: "Label clearly in UI/demo whether output is from a real model or a mock (decisions.md D2)".)*
- Phase 2 verified by `demo-verifier` (item 3 reworded to what was delivered; store/re-classify edge case at the cut-offs fixed; 23 backend tests pass)

## Phase 3 — Credit pricing + escrow
- [x] Pricing function: band + weight → credit value — `backend/src/pricing.js`, clean-equivalent kg × placeholder quality factors (D16)
- [x] Escrow state machine: `pending` → `matured` → `tradable`, or → `clawed_back` — `backend/src/escrow.js` over the DB-enforced states (D9, D17)
- [x] Audit flags → hold → clawback, **database side**: open/under-inspection flags hold covered credits; confirming a flag claws them back atomically; flag integrity enforced by migration 005. The Python `audit()` → DB writer that creates those rows was done in Phase 4. *(Original wording: "Wire audit engine flags (Phase 1) to trigger clawback".)*
- Phase 3 verified by `demo-verifier` (mutation-tested; atomic-confirm race found and fixed; 48 backend tests pass)

## Phase 4 — Backend API
- [x] Endpoints: submit lot, get credit value, list ward audit scores, trigger escrow transition — `backend/src/app.js`: `POST /api/quote`, `POST /api/lots`, `GET /api/credits` (+ `/:id/events`), `GET /api/wards`, `POST /api/audit/run`, `GET /api/audit/latest`, `POST /api/escrow/cycle` (optional simulated `now`), `POST /api/flags/:id/inspect|confirm|clear`, `POST /api/demo/inject`, `GET /api/meta` (data notice + placeholder labels), `GET /api/engine`
- [x] Connect audit engine (Python) to Node backend — pick the simplest integration that works in a week (subprocess, queue, or small internal API) — subprocess, JSON over stdin/stdout (D18): `chhanni_audit.service` + `backend/src/auditEngine.js`
- [x] Write `audit()` results into `audit_runs` (incl. `period_start/end`, `finished_at`), `ward_audit_scores`, `audit_flags` (D17; carried over from Phase 3). Holds take effect as soon as the run commits, because they're derived at read time (`listCredits`, escrow queries), so no escrow cycle is needed for a flag to hold credits. Releasing clean wards' matured credits to tradable still needs an explicit `POST /api/escrow/cycle`. The writer must:
  - write scores and flags in the same transaction as `finished_at`, so release never sees a finished run without its flags;
  - write a ward-level `audit_flags` row for every `ward_audit_scores.flagged = true`, because escrow reads flags, not the `flagged` column;
  - set `period_start/end` to the dates actually audited;
  - write only ward-level findings as holding flags. Entry-level roundness hints and ward-day hints go in that flag's `details`, not as extra open flags; otherwise clearing the ward flag would leave stray holds.
- [x] Seed synthetic wards + trip logs into Postgres (bulk COPY — ~147k rows for the demo seed); pass `ward_tonnage_logs.id` as `entry_id` so flags reference real rows — `npm run db:seed` (bulk `unnest` inserts, not COPY: 147,206 rows in ~5–11 s)
- [x] Submit-lot endpoint stores the classifier's *returned* `contaminationPct` and pricing's returned `weightKg`/`creditValue`, with a test (D15, D16)
- Phase 4 verified by `demo-verifier` twice (first pass: nothing blocking, 2 doc/test fixes plus robustness findings; second pass after typed errors and validation: all 5 checks pass, 2 tiny input gaps fixed). 83 backend + 130 audit-engine tests pass

## Phase 5 — Frontend dashboard
- [x] Contamination slider → live credit value — `frontend/` one-page dashboard (D19); slider + weight → `/api/quote` live
- [x] Ward integrity view (ranked by audit confidence) — ranked by strongest evidence (smallest q at full precision), with inspect / confirm / clear on each flag
- [x] Visible escrow state / clawback event — ledger state badges + per-credit history; simulated demo clock drives maturing
- [x] Show the banding source label ("Simulated scan — rule-based placeholder, not a trained model") wherever a band is shown (D15; carried over from Phase 2). If the 10% / 30% cut-offs are displayed, label them "placeholder cut-offs, not a standard"
- [x] Label all ward/lot data as synthetic in the UI; never show a per-capita figure or call `confidence_score` a probability (D13, D14). Strongly flagged wards have `confidence_score` 0.0 (q ≈ 1e-46 rounded); show it as e.g. "q < 0.0001", not "0% confidence"
- [x] Roundness localisation hints in a flag's `details` are the ward's entries that are exact multiples of the flagged resolution: injected *and* genuine ones. On the demo seed, the default injection gives 79 hints, which are 76 injected rows plus 3 genuine, and cover only 76 of the 144 injected rows. Precision and recall were never evaluated. Never label them "the tampered entries"; at most "entries worth inspecting first" (D18)
- [x] Label the quality factors, the "clean-equivalent kg" unit and the 28-day hold as placeholders wherever shown (D16, D17)
- [x] Render the derived **held** status (from `listCredits().held` / `holding_flag_ids`) with a "held since" time taken from the holding flag's `created_at`. Holds don't write `credit_events` rows, so the timeline must add them (D17) — done for current holds; known limitation: a hold later lifted by *clearing* its flag isn't shown in history, and the hold before a clawback is shown without a time
- Phase 5 verified by `demo-verifier` (first pass: 1 overclaim + 2 fixes + stage risks; all fixed and re-verified). Browser walkthrough of both beats at 1600×1000; no horizontal scroll at 375 px. 85 backend tests pass

## Phase 6 — Demo flow
- [x] Scripted two-beat demo (decisions.md D7), repeatable without manual fudging — run sheet `docs/demo-script.md`; `npm run demo:rehearse` asserts every step (3 identical back-to-back runs) — reset via `npm run db:seed -- --fresh` (TRUNCATE) or `npm run db:reset`; targeted DELETEs are blocked once flags exist (migration 005)
- [x] Earn-as-you-Sort stub payment trigger (mocked) — `stub_payouts` row per scanned lot, schema allows only `upi_sandbox_stub` / `simulated` (D20)
- [x] Simulated demo clock: pass `now` to `runEscrowCycle` to get past the 28-day hold, and have the narration say the time jump is simulated. Beat 2 includes the inspector-confirm step (flag holds → confirm → clawed back, D17)
- [x] Demo narration script states plainly: bands come from a simulated scan and a rule-based placeholder (not a trained model), all ward/lot data is synthetic, and the audit doesn't catch moderate over-reporting (D5, D14, D15; carried over from Phase 2)
- Phase 6 verified by `demo-verifier` (1 blocking narration fix + 5 non-blocking fixes applied, re-verified). 87 backend tests pass; rehearsal passes

## Phase 7 — Verification pass (do not skip)
- [x] Use the `demo-verifier` subagent to check every stat shown against `docs/data-sources.md` — UI, API fields, run sheet and README swept; every number is Verified (CRDT 11,862 TPD; CPCB own result) or labelled synthetic/placeholder
- [x] Confirm nothing out-of-scope (SPEC.md) crept into the build — manifests, lockfiles, code and docs checked; payouts schema-limited to the sandbox stub
- [x] Dry run the full demo end to end — browser dry run of `docs/demo-script.md` (19 on-screen checks) plus the verifier's independent 23-check API replay; `npm run demo:rehearse` passes; detection report and CPCB result regenerate byte-identically
- Phase 7 completed 2026-10-03: nothing blocking; 4 doc fixes applied (README refreshed, stale tasklist notes, D14 σ qualifier, run-sheet wording)

## Phase 8 — Photo scan (post-Round 2)
- [x] Photo scan → contamination estimate by item count vs declared stream (D24): `backend/src/photoScan.js`, migration 007 (`photo_scans`, `lots.photo_scan_id`), `POST /api/scan/sample`, `POST /api/scan/photo`, `GET /api/scan/samples`
- [x] Four illustrated sample lots (one per band, plus paper) for an offline, repeatable demo
- [x] Upload path through a vision model (Claude) with structured output; 503 with a "use a sample" message when no credentials
- [x] Dashboard: sample buttons, upload/take photo, item list with in/out-of-stream marks, source label; ledger shows where each estimate came from
- [x] 8 new backend tests (vision model stubbed), 95 backend tests pass; the two-beat rehearsal still passes (it doesn't exercise photo scan)
- Phase 8 verified by `demo-verifier` (no blocking issues; fixed: stale run-sheet answer, polymer names in model labels, 500 on a concurrent double-submit, cut-off basis note, polymer-named sample id)
- [ ] One live upload against the real vision model with credentials (never run; samples stay the stage default)
- [ ] Measure the vision path on real photos of weighed lots before quoting any accuracy (pilot)

## Phase 9 — Final round (WasteChakra final, 5 Jan 2027)
Plan: "Waste Chakra final: build plan" (2026-12-05). Every change gets a row in `docs/change-ledger.md` (D25). Feature freeze 26 Dec. Each task's "done when" is the check to pass before marking it `[x]`.
- [x] **T0** Tooling: change ledger, Stop hook + CI check, deny rules, decisions index in CLAUDE.md, Ponytail enabled in project settings (D25). *Done when:* a change without a ledger row is blocked by the hook and by CI — hook checked locally; CI check runs on the first PR.
- [~] **T1** Re-run all tests and the rehearsal from a fresh clone on the stage laptop. *Done when:* engine + backend tests and `demo:rehearse` pass; result logged. — Fresh cloud clone (Linux, Postgres 16) passed 2026-12-14: 130 engine, 95 backend, rehearsal PASSED. Stage laptop run still to do.
- [x] **T2** Review and merge PR 1 (photo scan, migration 007, D24); ledger rows for its files. *Done when:* PR merged; ledger covers every file it touched. — Ledger row L-001 added; PR 1 squash-merged to main 2026-12-14 with Sidh's OK.
- [~] **T3** M1: stage-test the photo scan on real lot photos and with the network off; add it to the rehearsal. *Done when:* rehearsal passes with network off and on. — Offline path checked (four samples, 503 without credentials). Photo-scan step now in `demo:rehearse`; rehearsal passed with the network removed (Linux network namespace) and uploads fail fast with a 503 that points to the samples (D30, L-015). Still to do: real photos with an API key (`demo:rehearse -- --check-upload`), on the stage laptop. Gemini is now the upload model when `GEMINI_API_KEY` is set (D31, L-017); live call never run (no key in the cloud).
- [x] **T4** M2: own-history audit check in the engine, inside the one BH correction, with tests (stats-auditor). *Done when:* unit tests pass; check runs inside the BH correction. — Done 2026-12-14 (`history.py`, 15 tests, 145 engine tests pass; D28).
- [x] **T5** M2: multi-seed evaluation on held-out seeds; new decisions entry on what may be claimed. *Done when:* table regenerates byte-identically; demo-verifier passes; go / no-go recorded in the ledger (go / no-go date 16 Dec). — Pre-registered verdict GO on seeds 6000–6099 (L-010, D28), conditional on ~5% typical (1 SD) month-to-month ward variation. Report regenerates byte-identically (4 vs 2 workers); demo-verifier passed (L-011). Not yet in the live demo (needs seeded history; follow-up).
- [x] **T6** M3: payout split (flat value + purity premium 40 / 40 / 20 picker / generator / platform), migration 008, UI line. *Done when:* backend tests cover the split; every rupee labelled simulated. Rates stay placeholders until the credit spec numbers are confirmed. — Done 2026-12-14 (D26, migration 008, 5 new backend tests, 100 pass; rehearsal passes). Rates and split remain placeholders: swap the constants in `backend/src/payouts.js` once the credit spec is confirmed.
- [x] **T5b** M2 follow-up: own-history check in the live demo (seeded past windows, daily-total history, `pad` injection, dashboard label, rehearsal step). *Done when:* backend + engine tests pass; `demo:rehearse -- --runs 3` passes; demo-verifier passes. — Done 2026-12-14 (D29, L-012, L-013).
- [x] **T7** S2: SWM 2026 stream and picker ID (synthetic) fields on lots. *Done when:* fields stored and shown; no claim of portal linkage. — Done 2026-12-21 (D39, migration 013): stream + synthetic picker ID stored, shown in scanner, ledger and lot page; labelled "not checked against any registry or portal". 7 new backend tests.
- [x] **T8** S1: printable QR label per lot (no custody chain). *Done when:* label prints from the lot view. — Done 2026-12-21 (D39): `/lot/<code>` page with QR (decoded back to its URL in a check), Print label prints the label only, lookup by code or URL; rehearsal step resolves the clawed-back lot. Not run on the stage laptop.
- [ ] **T9** S3: bulk-generator view with clean share and premium earned. *Done when:* view shows synthetic generators, labelled.
- [x] **T10** P1: pilot one-pager (one RWA or BWG + one MRF). *Done when:* one page, every number sourced. — Done 2026-12-21: Claude Doc "Chhanni Delhi pilot: one-page plan" (https://claude.ai/artifact/S3aNWsAhw71ZmJEG1FvDh2); partners not yet approached; budget reuses the deck's plan slide.
- [~] **T11** M4: rehearsal updated for new beats, offline runbook, 2-minute backup video; feature freeze 26 Dec. *Done when:* `demo:rehearse -- --runs 3` passes; video saved. — Rehearsal covers preflight, photo samples, both beats and own history; offline runbook in `docs/demo-script.md` §1 and §5; reset about 1 s instead of about 14 s; `-- --runs 3` passes in the cloud container (D30, L-015). Still to do: stage-laptop run and the 2-minute backup video (Sidh).
- [~] **T12** Deck v3 with screenshots from the frozen build. *Done when:* every number traces to `docs/data-sources.md`. Include the low-value-waste problem slide and cleanup-credits roadmap line (D27); use the report's own figures and the safe wording in data-sources.md. — In progress 2026-12-21: draft `Chhanni_TREX_Final_v3.pptx` in the project files adds compliance (SWM Rules 2026), scalability (bulk generators) and inclusion (payout split, registered pickers, cleanup credits as roadmap) slides, 10 slides total. Screenshots from the frozen build still to swap in; generator view (T9) and picker ID (T7) are labelled "in build" and must be relabelled if they miss the freeze.
- [ ] **T13** Final demo-verifier pass over app, rehearsal and deck. *Done when:* nothing blocking.
- [ ] **T14** Full timed rehearsals on the stage laptop. *Done when:* two clean runs in a row.
- [x] **T15** Email the hostel accommodation request (team, by 15 Dec). *Done when:* request sent. — Sidh confirmed the request was sent (2026-12-14).
- [x] **T16** Hygiene (weakness review items 7, 8, 13): loopback bind, operator token, `npm audit fix`, one photo per lot, fixed audit window (D32). *Done when:* each has a test, full suites and `demo:rehearse` pass, app started and checked. — Done 2026-12-20 in the cloud container: 158 engine / 142 backend tests, rehearsal `--runs 3` passed, dashboard checked in a browser with and without a token. Not run on the stage laptop.
- [x] **T17** Weakness review item 1 (cheap fix): simulated MRF-receipt reconciliation per lot, migration 011 (D33). *Done when:* a short receipt holds only its lot, release needs a receipt, rehearsal shows it, every figure labelled simulated or placeholder. — Done 2026-12-21 in the cloud container (10 new tests; rehearsal step). Not run on the stage laptop.
- [x] **T18** Weakness review items 5/11 (cheap fix): confirm claws back only the credits the inspector names (D34). *Done when:* an honest credit in a confirmed ward-period is released, with tests and a rehearsal step. — Done 2026-12-21 (5 new tests; rehearsal step with a second collector in SYN-W27).
- [x] **T19** Weakness review item 1: every lot enters its ward's tonnage log, migration 012 (D35). *Done when:* the audit sees lot rows, beat-2 numbers unchanged, reset removes lot rows. — Done 2026-12-21 (5 new tests; beat 2 still q ≈ 6.7 × 10⁻⁴⁶, 144 rows).
- [x] **T20** Dashboard visual polish before the freeze: CSS and fonts only, no behaviour or wording change (D36). *Done when:* build, backend suite and `demo:rehearse` pass; before/after screenshots show every honesty label still visible. — Done 2026-12-21 in the cloud container (164/164 backend, rehearsal passed). Not run on the stage laptop.
- [x] **T21** CI safety net: engine tests, backend tests (Postgres service) and the dashboard build on every pull request and push to `main` (D37). *Done when:* the new workflow is green on its own pull request. — Done 2026-12-21: PR 11 green on first run (158 engine, 164 backend, build).
- [x] **T22** Unslop UI pass and feature-check fixes (D38): escrow ledger fits at 1100 and 1440 px without sideways scrolling, per-kind injection wording, upload hint names the real provider, no console 404 before the first audit. *Done when:* build, backend suite and `demo:rehearse` pass; before/after screenshots at 1440 and 1100 px. — Done 2026-12-21 in the cloud container (165/165 backend, rehearsal passed). Not run on the stage laptop.
- [x] **T25** Cleanup credits for low-value waste, thin and switchable (D40, migration 014). *Done when:* own ledger and unit, credit only on a simulated receipt, short receipt held, tests, build and `demo:rehearse -- --runs 3` pass with beat 2 unchanged. — Done 2026-12-21 in the cloud container (19 new tests, 184/184 backend after merging main 46538fb; rehearsal --runs 3 passed, q = 6.7 × 10⁻⁴⁶). Not run on the stage laptop.
- [x] **T27** Photo-scan accuracy test on real web photos, tuned in up to 3 rounds (D43). *Done when:* labelled set, harness and results table are in a PR; held-out set run once after tuning; deck wording limited to what the held-out set supports. — 51 photos labelled by eye before any scan (30 tuning / 21 held-out); harness runs the real `scanPhoto`. Tuning done (3 rounds on the laptop, none beat the original prompt on "contaminated called clean"); original prompt kept. Held-out (21, run once): 14/21 bands right, 2 contaminated called clean; single items and sorted lots 7/8, dense piles 7/10, distant and sparse 0/3. Quotable wording in data/photo-scan-eval/RESULTS.md. (Numbered T27 because open PR 16 uses T26.)
