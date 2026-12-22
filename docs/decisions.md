# Decisions — Chhanni

ADR-style log. Each entry: Context / Decision / Why. If a decision is later superseded, mark it superseded here rather than deleting it — history is useful.

## D1 — MVP scope: Layers B+C only
**Context:** The full concept combines contamination banding (vision), a statistical audit layer (Benford's Law + socio-economic baseline), escrow settlement, and a UPI incentive layer. Build window is about one week.
**Decision:** Build the statistical audit engine and escrow state machine as the working, demo-ready core. Contamination banding ships as coarse 3-band classification. UPI is a sandboxed stub, not real payments.
**Why:** The audit layer is the stated differentiator vs Recykal SmartSkan and vs blockchain credit systems (Alamsyah & Ramdhani, 2025) — it's the part a better classifier alone can't fake, and it's realistically buildable and testable in the time available.

## D2 — Contamination banding, not polymer-level classification
> *2026-10-04: this **Context** (the evidence) is **superseded by D21**. The numbers below misstate Thielmann et al. The **Decision** is unchanged.*

**Context:** Thielmann et al. (2025) report CV accuracy collapsing from >87% on lab benchmarks (TrashNet, TACO) to ~24% mAP on cluttered real waste streams (ZeroWaste-f).
**Decision:** Classify into 3 bands only — clean / mixed / heavily contaminated. Never claim polymer-level purity (PET vs HDPE etc.) anywhere in the demo, UI, or slides.
**Why:** Coarse banding is defensible at achievable accuracy. Fine-grained claims are not, and overclaiming here is the single most exploitable weakness a technical judge would find — Recykal's own public figures (>90% at controlled collection-centre scanning) make the gap easy to spot if we overreach.

## D3 — No real blockchain or smart contract
> *2026-10-04: the description of Alamsyah & Ramdhani in this Context is **corrected by D22**. The paper says "validator collusion or reporting errors", not "fraudulent documentation", and its dual authorization was simulated. The Decision is unchanged.*

**Context:** Escrow/clawback is core to "Why This Is Different" — it closes the oracle-problem gap cited from Alamsyah & Ramdhani (2025), whose own dual-authorization workflow still admits residual vulnerability to collusion and fraudulent documentation.
**Decision:** Model escrow and clawback as a Postgres-backed state machine (credit states: `pending` → `matured` → `tradable`, or → `clawed_back`), not an actual smart contract.
**Why:** A toy smart contract demo adds complexity without adding credibility. The mechanism — hold, then mature, then settle — is the point, not the ledger technology. Real blockchain settlement stays explicit roadmap (see SPEC.md).

## D4 — UPI payments: sandbox/stub only
**Decision:** The "Earn-as-you-Sort" payment flow is simulated — no real money movement, no real KYC or payment-rail integration.
**Why:** The concept note commits to this explicitly. Claiming a working payment rail would be unverifiable in a judged demo and isn't needed to prove the mechanism works.

## D5 — Synthetic ward data with injected tampering
> *2026-10-04: in practice the calibration uses **only** the Verified CRDT 11,862 TPD figure. No CPCB figure is used (D23).*

**Context:** No direct access to real MCD ward-level tonnage logs.
**Decision:** Generate synthetic ward-level daily tonnage data, calibrated to real CPCB/CRDT aggregate figures where possible (see data-sources.md), and inject synthetic tampering (rounded/fabricated entries) to demonstrate detection.
**Why:** This is the honest, buildable version of the demo. State this plainly in the deck and demo narration — never imply live MCD data access we don't have.

## D6 — Ground truth sources
> *2026-10-04: source statuses and what each claim rests on are **superseded by D23**. "CPCB MSW composition benchmarks" are not verified and can't be traced to a primary source. Thomaz et al. covers composition, not generation.*

**Primary sources:** CPCB MSW composition benchmarks, CRDT/IIT Delhi MCD SWM proposal (2026) tonnage figures, Thielmann et al. (2025), Zahran et al. (2014), Thomaz et al. (2023), Alamsyah & Ramdhani (2025), Recykal SmartSkan public disclosures.
**Status:** See `docs/data-sources.md` for per-citation verification status. Do NOT present an unverified figure as confirmed fact in any judge-facing material — soften the claim or omit it instead.

## D7 — Two-beat demo is the fixed target
**Decision:** The demo must show, in sequence: (1) a sample lot scanned, credit value changing live as the contamination band changes; (2) tampered ward data injected into the log and flagged by the audit layer before the credit matures to tradable.
**Why:** This is what's promised by the concept note's "Build and Feasibility" section. Every build task should trace to making one of these two beats work reliably — not to unrelated polish.

## D8 — Team
TREX — Siddharth Raj, Parth Badgujar. Theme: Circular Economy, Compliance & Credit Trading. Round 1 concept note submitted and selected (top 150).

## D9 — Escrow transitions enforced in the database; `tradable` is terminal
**Context:** D3 defines `pending` → `matured` → `tradable`, or → `clawed_back`, but doesn't say which states a clawback can come from.
**Decision:** Clawback is allowed only from `pending` or `matured`. `tradable` and `clawed_back` are both terminal (no further updates of any kind). Every clawback must reference the `audit_flags` row that caused it, and only clawbacks carry a flag (two-way `clawback_requires_flag` constraint). A credit's lot, value and pricing version are fixed at creation; its reason and clawback flag change only as part of a state transition; credits can't be deleted. Every state change is appended to `credit_events` by a trigger; that table rejects UPDATE/DELETE and rejects direct INSERTs (it only accepts inserts made from inside a trigger — today that's only the credits trigger, so any future migration adding another inserting trigger must keep that true).
**Why:** The pitch is that the audit catches bad data *before* a credit becomes tradable (D7 beat 2) — escrow is the hold period, and once released the credit is settled. Allowing post-tradable clawback would blur that story. Enforcing it in the DB means a row-level edit from app code or a demo script can't produce an illegal transition, silently rewrite or erase a clawback, or leave the credit and its history disagreeing — `backend/test/schema.test.js` covers each case. Scope of the guarantee, stated honestly: it covers row-level INSERT/UPDATE/DELETE only. `TRUNCATE` (of any table, including `credit_events` on its own) and `npm run db:reset` are deliberately still possible so the demo can be rerun from clean, and the local app role (`chhanni`) is itself a Postgres superuser, so it could disable triggers (e.g. `session_replication_role = replica`) — this is a data-integrity guard against bugs and demo-script shortcuts, not a security boundary. Don't describe it as tamper-proof in judge-facing material.

## D10 — Repo layout and tooling
**Decision:** Root-level `frontend/` (Vite + React), `backend/` (Express 5, `pg`, ESM, Node's built-in `node:test` runner, plain-SQL migrations in `backend/db/migrations/` applied by `npm run db:migrate`, tracked by filename — `001_init.sql` was revised in place before any data existed; from here on, schema changes go in new numbered files, never edits to applied ones), `audit-engine/` (Python package `chhanni_audit`, own `.venv`, pinned `requirements.txt`, pytest), `data/` (`synthetic/` vs `public/`). Postgres 17 runs locally (see D11). One root `.env` (copied from `.env.example`) is read by the backend via Node's `--env-file-if-exists`.
**Why:** Fewest moving parts for a one-week build: no ORM, no test framework dependency, no dotenv. The ward tonnage log lives in Postgres (`ward_tonnage_logs`) so D7 beat 2 is a real write into the log followed by an audit run, not a file swap. Its `is_injected_tamper` column is ground truth for scoring detection on synthetic data only — the audit engine must never read it.

## D11 — Local Postgres via `embedded-postgres`, not Docker
**Context:** On the primary dev/demo laptop (Windows Insider build 26300, Docker Desktop 4.69), Docker Desktop crashes on every start: Unix-socket files it created on the previous run (`%LOCALAPPDATA%\Docker\run\dockerInference`, `%LOCALAPPDATA%\docker-secrets-engine\engine.sock`) become unreadable to Windows, so it can't remove them and aborts.
**Decision:** The default local database is real Postgres 17 binaries from the `embedded-postgres` npm package (pinned dev dependency), started with `npm run db:start` in `backend/`; the cluster lives in `<repo>/.pgdata` (gitignored). `docker-compose.yml` stays as an equivalent alternative for machines where Docker works — same credentials, port and DB name, so `.env` doesn't change.
**Why:** The live demo can't depend on Docker Desktop starting cleanly on this machine. Same Postgres major version and wire protocol either way, so nothing downstream (backend, audit engine) cares which one is running.

## D12 — Where the digit tests apply: per ward, on trip-level entries
> *2026-12-21: every scanned lot now also writes one row to its ward's log (**D35**), so the log holds seeded trips, injected demo rows and lot deliveries.*

**Context:** Benford's Law only holds for data spanning several orders of magnitude. One ward's daily totals span ~0.2 orders of magnitude in the synthetic data, so a first-digit test on them is invalid.
**Decision:** One `ward_tonnage_logs` row = one collection trip. The first-digit Benford test (chi-square plus D*) runs per ward over its trip entries in the audit window (default 28 days), never on daily totals. In the per-ward audit, a ward is marked not applicable (no p-value) when its smallest expected digit count is too low for the chi-square approximation (roughly < 110 entries) or its values span less than the minimum orders of magnitude. The synthetic data never hits this (smallest ward: 1,143 entries), but smaller or real wards in Phase 4 will. The separate arbitrary-series function `benford_conformity` (used for the real CPCB data) behaves differently: simulated p-value for 20 ≤ n < 110, `not_applicable` for n < 20 or a span < 1 order of magnitude. A second digit-analysis test, `roundness` (excess of values that are exact multiples of 10 kg / 100 kg / 1 t vs other wards), was added because rounding barely moves first digits. Default Benford reference is the plain law (SPEC item 3); a `peer` reference (compare against other wards' digits) exists as a setting.
**Why:** Keeps the test inside its validity conditions. Stated plainly: clean synthetic trip loads are Benford by construction, so synthetic results show "the detector works *if* clean data conforms". The sensitivity run showed that if real trip loads are only approximately Benford, plain-Benford false flags can be very high (up to ~98% of clean wards in one lognormal setting) while the peer reference stays at 0 — so for any real ward data, switch to `benford_reference='peer'` first.

## D13 — Baseline model, decision rule, and confidence score
**Decision:** Expected ward tonnage comes from a robust fit on population/income/sanitation using only the *other* wards (leave-one-ward-out), so tampered data can't train the model to accept itself. It is one-sided (flags over-reporting only, fixed before testing). It flags whole wards for the period, plus single-day spikes (`baseline_daily`) — not individual trips, since one trip can't be judged against a ward-level prediction (a deliberate narrowing of SPEC item 3's "flags entries"). All ward×check p-values go through one Benjamini–Hochberg correction at q = 0.01, fixed in advance. `confidence_score` = the smallest BH-adjusted p-value across a ward's checks.
**Why:** Pre-fixed thresholds and multiple-testing control keep the false-flag rate honest (1 falsely flagged ward in 1,200 clean ward audits — 40 wards × 30 seeds, 4 checks each). The confidence score ranks wards by strength of evidence; it is **not** a probability that a ward's data is genuine — never label it that way in UI or slides. The generator and model share a functional form, so the baseline partly recovers it by construction.

## D14 — What the audit catches, and what the demo and deck may claim
> *2026-12-14: the "moderate inflation" bullet is **extended by D28** (own-history check). The cross-ward numbers below are unchanged.*

**Context:** Phase 1 results (synthetic, 30 seeds; held-out seeds for demo sizing) — see `data/synthetic/synthetic_detection_report.json`, reproducible with `python -m chhanni_audit.run_detection`.
**Decision:** Claims are limited to what the numbers support:
- Rounded entries: caught by `roundness` (≥1.5% of a ward's entries → 100% on 100 held-out seeds).
- Fabricated entries: caught by Benford when spread (≥30% of entries → 98%) or by `baseline_daily` when concentrated on one day (≥5% → 98%).
- Over-reporting: only gross inflation is caught. Whole-ward ×2.5: 100% for a single target ward (held-out seeds), 97.5% when 4 wards are inflated at once (power seeds). ×2.0: 93% single-target (calibration seeds), 77% with 4 targets (power seeds). These rates hold only for the synthetic setting of unexplained ward-to-ward variation (σ = 0.10). At σ = 0.20, detection at ×2.0 falls to 10%, and the real-world spread is unknown. **Moderate inflation is not reliably detected** (at the default σ = 0.10: ×1.3 caught in ≤ 5% of cases, ×1.5 in ≤ 27%, across the reported runs and the verifier's independent fresh-seed re-check; with less ward-to-ward variation, σ = 0.05, ×1.5 was caught in 90% of sensitivity runs and ×1.2 in 10%, so detection depends on a real-world spread we don't know). The deck and demo must not claim otherwise; "compare each ward with its own history" is the stated next step, not a built feature.
- These rates hold for the default 28-day audit window only. In verification, a custom 5-day window also flagged a ward with no injected rows (`baseline_daily`, q = 0.0086), so the demo must audit the default window.
- D7 beat 2 injects rounded or fabricated entries into one ward, sized from the held-out table (e.g. rounded phantom entries at 1.5% of the target ward's entries), not inflation. Demo default: seed 2026, target ward SYN-W27 (the largest ward). Misses in re-checks were all small wards, so if the seed or target changes, re-check that ward's row in the detection report rather than assuming the headline rate.
- The synthetic populations imply a per-capita generation rate that is an artefact of synthetic choices; no per-capita figure is ever displayed (data-sources.md has no verified one).
**Why:** The single most damaging thing in a judged demo is a claim a technical judge can break. The two-layer story ("digit tests catch rounding/fabrication; the baseline catches gross over-reporting; neither substitutes for the other") is true as stated and is backed by the per-tamper-type table.

## D15 — Contamination banding is a rule-based placeholder, labelled as such
**Context:** SPEC item 2 allows a rule-based placeholder or a simple model trained on a public dataset, time-boxed. The public waste-image datasets we considered (TrashNet, TACO, ZeroWaste) label or segment individual objects; we found none with lot-level contamination labels (not an exhaustive survey). A proxy could be derived from segmentation masks, but it would measure image area, not weight, from a narrow set of scenes, and the band cut-offs would still be ours. So a "trained" band classifier would rest on labels we'd effectively be inventing. (If this reasoning goes into the deck, add and verify a data-sources.md row first.)
**Decision:** `backend/src/banding.js` maps a simulated-scan input — an estimated contamination share (0–100% of lot weight) — to one of the three D2 bands using placeholder cut-offs: clean < 10%, mixed 10–<30%, heavily contaminated ≥ 30%. Every result carries `source = 'mock_rule_based'` (also stored in `lots.band_source`) and the label "Simulated scan — rule-based placeholder, not a trained model", which the UI and demo narration must show. The input % is stored on the lot (`lots.contamination_pct`, migration 002) so each band is traceable to its input. The classifier rounds the input to the column's 2 decimals before banding (e.g. 9.999 → 10.00 → mixed; rounding is on the binary value, so exact half-cent inputs can go either way — which is why callers must store the *returned* `contaminationPct`, never the raw input), migration 003 requires the input on every mock-banded lot, and `backend/test/banding-db.test.js` checks that stored lots re-derive to the same band at the cut-offs.
**Why:** A transparent rule is more honest than a model trained on labels we made up, and it costs nothing against the Phase 1 time budget. The 10% / 30% cut-offs are demo design parameters, not an industry, CPCB or buyer standard, and must never be presented as one. Swapping in a real classifier later only has to produce the same `{band, source}` shape.

## D16 — Credit pricing: clean-equivalent kilograms with placeholder quality factors
**Decision:** `backend/src/pricing.js` prices a lot as `credit_value = weight_kg × quality_factor(band)`, in **clean-equivalent kg** (not rupees). Factors: clean 1.0, mixed 0.5, heavily contaminated 0.1. `pricing_version = 'placeholder-v1'` is stored on every credit. Weight is priced as stored (2 decimals) and the value is rounded to the column's 4 decimals.
**Why:** A quantity unit makes the band → value effect visible (demo beat 1) without inventing a market price, which data-sources.md can't back. The factors are placeholder demo parameters, not market prices or a buyer/CPCB standard, and must be labelled that way wherever they're shown. Heavily contaminated lots keep a small non-zero factor so the slider shows a continuous drop rather than a cliff — a presentation choice, not a claim about recycler economics. Any rupee figure (e.g. the Earn-as-you-Sort stub, Phase 6) needs its own clearly-labelled simulated rate.

## D17 — Escrow timing, holds, and how audit flags reach credits
> *2026-12-21: confirming a flag now claws back only the credits the inspector names (**D34**); release also needs the lot's simulated MRF receipt, and a short receipt opens a flag on that lot alone (**D33**). The rest is unchanged.*

**Context:** D3 fixes the states; it doesn't say what moves a credit between them. D13 shows statistical flags still produce occasional false alarms (about 1 run in 30 had a false flag on clean data).
**Decision:** `backend/src/escrow.js`:
- A credit is issued `pending` with `matures_at = scanned_at + 28 days` (placeholder hold = one audit window). Maturing needs only the hold to elapse with no holding flag; it's becoming *tradable* that requires audit coverage (next bullets).
- **Held** is derived, not a new state: a credit is held while an `open` or `under_inspection` audit flag covers its lot's ward and scan date (local IST calendar date). Held credits can't mature or become tradable.
- `pending → matured` when the hold has elapsed and the credit isn't held. `matured → tradable` when it isn't held and a *finished* audit run covering the lot's scan date has scored its ward. A ward with no entries in the window gets no score, so its credits are never released by default.
- A statistical flag **holds**; it doesn't claw back. An inspector moves the flag to `confirmed`, which claws back every pending/matured credit it covers, each pointing at that flag. `cleared` lifts the hold, unless another open or under-inspection flag also covers the lot. Confirm and clawback happen in one SQL statement, so no escrow cycle can see the flag confirmed before its credits are clawed back.
- Flags are guarded in the database like credits (migration 005; same scope limits as D9):
  - new flags start `open`;
  - status only moves forward: `open` → `under_inspection` / `confirmed` / `cleared`, and `under_inspection` → `confirmed` / `cleared`. Inspection is optional, so `open` may go straight to either outcome;
  - every flag has a bounded, ordered period, both ends inclusive (no NULL "holds everything in the ward" flags);
  - apart from status, a flag is immutable and can't be deleted, since deleting one would silently lift a hold.
- Phase 3 implements the database side of "audit flags trigger clawback". Writing the Python engine's `audit()` output into `audit_runs` / `ward_audit_scores` / `audit_flags` (including the new `audit_runs.period_start/end`, migration 004) is the Phase 4 integration.
**Why:** Clawback stays tied to a *failed* audit as D3 requires, where "failed" means confirmed on inspection, so one false alarm can't destroy legitimate credits. This matches SPEC items 4 and 5 ("visible state transition … when a flagged lot is held", "flaggable for inspection"). Demo beat 2 becomes: inject tampered entries → run audit → ward flagged and its credit visibly **held** before it can mature → inspector confirms → **clawed back**. The 28-day hold is a design parameter, not a regulatory figure.

## D18 — Node ↔ Python integration: subprocess with JSON over stdin/stdout
**Decision:** The backend runs `audit-engine/.venv/Scripts/python.exe -m chhanni_audit.service <generate|inject|audit|version>`, writes one JSON request to stdin and reads one JSON response from stdout (diagnostics on stderr; non-zero exit = error). Node owns every database read and write. The Python engine stays a pure function of the data it's given, with no DB driver. Node never sends `is_injected_tamper` to the engine. Demo tampering uses the engine's own injector in add mode (new phantom entries appended to the log, never edits), with the held-out-validated default sizes (D14).
**Why:** It's the simplest integration that works in a week: no queue, no extra service to keep running, and no new dependencies. Keeping DB writes in Node means the escrow and flag rules (D9, D17) are applied in one place, and the engine's detection results stay identical to the evaluated `pipeline.audit()` (tested). The cost is about 18 MB of JSON per full audit, which is fine at demo scale (measured: the full seed-2026 audit takes ~3.5 s in the engine and ~3–7 s end to end, with ~225 MiB peak; seeding takes ~5–11 s).
**Details that matter later:**
- The service must run with cwd = `audit-engine/` (the package isn't pip-installed).
- `audit` clamps the window to the first and last entry dates actually present inside the requested bounds, because `pipeline.audit()` would count empty days as zero tonnage and bias the baseline. That clamped window is what `audit_runs.period_start/end` records.
- The service checks its own `db` section before returning it: every flagged ward has at least one ward-level flag, there are no hint rows, and every flag carries the run period. If any check fails it exits non-zero, so Node never writes a malformed run.
- Default demo injection sizes, each checked by a test against the held-out table:
  - round / spread: 1.5%;
  - round / last_day: 1.5%;
  - fabricate / spread: **30%**;
  - fabricate / last_day: 7.5%.
  For fabricate / spread we took 30% rather than the 40% margin size. At 40% the phantom rows add ~58% to the ward's tonnage, and the baseline co-fires in 41% of held-out runs, so the demo would stop showing what the digit test alone catches.
- `npm test` runs against a separate `chhanni_test` database (`backend/scripts/run-tests.js`), and the end-to-end API test drives the real engine.
- Roundness localisation hints in a flag's `details` are every entry in the ward that is an exact multiple of the flagged resolution, so they include genuine round values. Demo seed, default round/spread injection into SYN-W27: 79 hints = 76 injected + 3 genuine, covering 76 of the 144 injected rows. Precision and recall are unevaluated, so present the hints as "entries worth inspecting first", never as "the tampered entries".
- API errors are mapped by type (`backend/src/errors.js`), not by message text. Validation errors return 400, missing resources 404, flag-status conflicts 409, engine input errors 400, other engine failures 502, and anything untyped 500. Known gap: the Python service reports *any* `ValueError` as `invalid_input`, so an engine bug that raises a numpy/pandas `ValueError` would surface as a 400. Node validates inputs first, so API callers can't currently reach that path.

## D19 — Dashboard: one projector-first page, simulated clock, evidence shown as q
**Decision:** `frontend/` is one page sized for a projector:
- **Left column:** ① *Scan a lot* (beat 1), then the escrow ledger and an activity log.
- **Right column:** ② *Audit the ward logs* (beat 2), with the demo-tampering controls next to the ward integrity table they affect.
- **Persistent banner:** shows the API's SYNTHETIC data notice.
- **Placeholder labels** come from `/api/meta`, so they can't drift from the backend:
  - band cut-offs and quality factors;
  - the credit unit and the 28-day hold;
  - "Simulated scan — rule-based placeholder, not a trained model".
- **Demo clock:** a simulated date kept in the browser (localStorage, falling back to memory). It starts at 2026-08-02 10:00 IST, the last day of the synthetic log window, so "today" lines up with the audit window. New lots are stamped with it.
  - "+1 / +7 / +30 days" advance it and run the escrow cycle. They're disabled until a credit exists.
  - Run audit and Clear flag also run the escrow cycle at the current demo time (`settle()`).
  - When the dataset is fresh (no credits and no audits, e.g. after a CLI reseed), the app rewinds the clock to the start date.
  - Once the clock passes the last log date (from `/api/meta` `logWindow`), the scanner warns that new lots fall outside every audit window. It shows at the +30-day step of the scripted demo, which is expected.
  - Real wall-clock times appear only in event and activity logs, labelled "system time".
- **Ward evidence** is shown as the BH-adjusted *q* value: the smallest of the ward's flag scores, in full precision, e.g. 5.4 × 10⁻⁴⁶. It's labelled "lower = stronger evidence … not a probability", never as a percentage or "confidence".
- **Flag actions** sit on each flag: start inspection, confirm (claws back), clear.
- **Held** is a badge on the credit ("Held · flag #N"), and the credit history adds the hold step. Known limitation: a hold that ended because its flag was *cleared* doesn't appear in the history, and an inferred hold before a clawback has no time.
- **Ranking:** the ward table is ordered by each ward's smallest flag q at full precision, then by stored confidence, because strongly flagged wards all round to 0 at 4 dp.
- **Localisation hints** read "entries worth inspecting first … not a list of tampered entries" (D18).
- **Reset demo** calls `POST /api/demo/reset` (truncate + reseed 2026) and resets the clock.
**Why:** Both beats have to be visible at once on one screen, with every number traceable (data-sources.md, or a labelled synthetic/placeholder value). A simulated clock is the only honest way to show a 28-day escrow hold in a live demo. The narration must say the time jump is simulated (Phase 6).

## D20 — Earn-as-you-Sort stub, and an automated rehearsal of the two beats
**Decision:**
- **Earn-as-you-Sort.** Every scanned lot records one `stub_payouts` row in the same transaction as the lot and credit (migration 006, `backend/src/payouts.js`): amount = credits × a placeholder rate of ₹1.00 per credit, to collector `SYN-COLLECTOR-01` by default. CHECK constraints allow only `rail = 'upi_sandbox_stub'` and `status = 'simulated'`, so the table can't record anything resembling a real payment. No payment API is called, and `UPI_SANDBOX_KEY` is unused. The UI shows the payout as "simulated UPI payout (sandbox stub, no money moves; placeholder rate)". The payout isn't reversed on clawback: reversals belong to a real payment rail, which is out of scope (SPEC).
- **Rehearsal.** `npm run demo:rehearse` (`backend/scripts/demo-rehearsal.js`) drives both beats through the same HTTP API the dashboard uses, on the demo database: reset → quotes → two scans → clean audit → default injection → re-audit → +30 days → inspect/confirm. It asserts every outcome the narration relies on and resets the data afterwards (`--runs N` for a repeatability check, `--keep` to inspect the final state). The run sheet and narration are in `docs/demo-script.md`.
**Why:** SPEC item 6 asks for a mocked payment trigger "when a lot is scanned and scored". Making the stub enforceable in the schema keeps D4 true even if someone edits the code. The rehearsal turns "repeatable without manual fudging" (SPEC success criteria) into something that can be checked: three back-to-back runs gave identical results (144 injected rows, only SYN-W27 flagged at q ≈ 5.4 × 10⁻⁴⁶, the same clawback), at about 22 s per run.

## D21 — D2's evidence corrected after re-reading Thielmann et al. (2025)
**Context:** D2 cited Thielmann et al. (2025) as ">87% on lab benchmarks (TrashNet, TACO) to ~24% mAP on … ZeroWaste-f". On 2026-10-04 we read the paper in full. In *IEEE Access* 13:151934–151953, p. 151944, the comparison actually pairs different datasets, metrics and models:
- Mask R-CNN: 87.2% mAP on ReSORT-IT (a lab-setting dataset) vs 24.3% mAP on ZeroWaste.
- DeepLabV3: 90.9% mIoU on TACO, vs its successor DeepLabV3+ at 52.1% mIoU on ZeroWaste.
- TrashNet's figure is 94.7% *classification accuracy*, a different task.

The 24.3% is ZeroWaste's original baseline. The review's best ZeroWaste-f detection is 34.25% mAP, and Abid et al. (2025, arXiv:2508.18799, accepted at BMVC 2025 per its arXiv record) report 51.6 mAP with fine-tuned transformer detectors. Other industrial-grade datasets in the review score higher than ZeroWaste: WaRP reaches 60.2% mAP (TOOD) and SpectralWaste 69.96% mIoU (COSNet).

**Decision:** D2's decision stands: three coarse bands only, and never polymer-level purity. The evidence is restated as the exact pairs above, each with its own model, metric and dataset. The 51.6 mAP result (Abid et al.) is the caveat. We retire the "collapses to ~24%" headline and the ">87% on TrashNet/TACO" phrasing everywhere. Verbatim quotes are in `docs/data-sources.md`.

**Why:** The gap the review documents is still large. On ZeroWaste the representative figures are 24.3% mAP and 52.1% mIoU, with 51.6 mAP for 2025 detectors. Other industrial datasets reach 60–70. In lab and in-the-wild settings the figures are 87–91 (94.7% for TrashNet classification, a different task). Quote figures only per dataset, never as one "industrial" range. Coarse banding therefore remains the defensible scope. But quoting only the 24% baseline would be easy for a judge to break with the 2025 results, and pairing TrashNet/TACO with an mAP figure was simply wrong. The argument is now somewhat weaker as a single number and stronger as a citation.

## D22 — Alamsyah & Ramdhani (2025) verified; D3's description corrected
**Context:** D1 cites the paper as a blockchain credit system, and D3 cites it for the oracle-problem gap. Read in full on 2026-10-04 (*Waste Management Bulletin* 3:100250). The paper:
- builds a blockchain plastic-credit system (dual-token ERC-20/ERC-721 on Polygon PoS);
- *simulates* a dual-authorization workflow, needing a third-party validator and a government representative to approve (p. 8);
- states that this "does not entirely eliminate reliance on off-chain data, introducing residual vulnerabilities such as validator collusion or reporting errors, commonly referred to as the oracle problem" (p. 9).

**Decision:** Mark the source Verified. D1's description is accurate. D3's phrase "collusion and fraudulent documentation" is replaced by the paper's own words, "validator collusion or reporting errors", noting the workflow was simulated. The paper's "15–20 %" latency/cost figure for decentralized oracles is a hedged "may" with no measurement behind it. Quote it only with "may", or leave it out.

**Why:** The escrow pitch (audit before credits trade) leans on this paper's own admission that dual authorization leaves an oracle problem. Using its exact wording keeps that claim unbreakable.

## D23 — Source statuses after the citation pass (supersedes D6's list; clarifies D5)
**Context:** D6 listed seven "primary sources", three of them never checked. The earlier note said Zahran (2014) and Thomaz (2023) might be mis-cited or hallucinated. Both turned out to be real papers; their PDFs were in `D:\Hackathons\WasteCHakra\papers\`, and their DOIs resolve.

**Decision:** Statuses as of 2026-10-04 (details and quotes in `docs/data-sources.md`):
- **Zahran et al. (2014), *J Risk Uncertain* 49:235–257: Verified.**
  - What it shows: Benford first-digit tests applied to US EPA TRI self-reported lead emissions.
  - Use it as precedent that Benford is used on regulatory self-reports. The paper does describe a validation, but an *indirect* one: Benford deviation compared across emission categories with more or less reporting discretion. There is none against confirmed fraud.
- **Thomaz et al. (2023), *Waste Management Bulletin* 1:11–17: Corrected.**
  - What it shows: an ANN on population, GDP, water supply and sanitation predicts the gravimetric *composition* and *specific weight* of MSW in one city (Rio de Janeiro). The authors propose it for auditing third-party composition data.
  - What it doesn't show: waste *generation*.
- **CPCB Delhi composition figures: still Unverified.**
  - They're absent from the CPCB MSW Annual Reports for 2016-17, 2019-20, 2020-21 and 2021-22.
  - They appear only in Meena et al. (2023), Table 3, captioned "(CPCB, 2007)". That review's reference list has no CPCB 2007 entry.
  - They're used nowhere in the build. Don't use them in judge-facing material.
- **What the audit-engine pitch (D1) now rests on:**
  - *Benford layer:* Zahran (2014) as precedent; our own reproducible synthetic results (D14); our weak real-data check on CPCB state tables (data-sources "Own result").
  - *Baseline layer:* our own synthetic evaluation (D13, D14) only. Thomaz is at most a loose precedent that socio-economic models can cross-check reported waste data. It doesn't support predicting tonnage.
- **D5 calibration:** the synthetic generator is calibrated only to CRDT's 11,862 TPD (Verified; `audit-engine/chhanni_audit/calibration.py`). D5's "CPCB/CRDT aggregate figures" is broader than what's built. No code change is needed, because no unverified figure enters the data.

**Why:** D6 told us not to present unverified figures as fact. Now every literature claim is either quoted from its primary text or explicitly restricted. A judge who opens any cited paper will find what we said it says.

## D24 — Photo scan feeds the contamination estimate; banding is unchanged
**Context:** The concept note's demo is "scan a sample lot … watch credit value change live". Until now the scan was a slider (D15). The demo is stronger if a real photo, or a sample lot, sets the estimate. D2 and D15 still apply: three coarse bands, no polymer-level purity, no trained band classifier.
**Decision:**
- A photo scan returns a contamination **estimate**: the share of visible items outside the lot's declared stream (plastic, paper, metal or glass), **by item count, not weight**. That estimate goes through the unchanged rule-based cut-offs (D15) and pricing (D16).
- Two sources, stored in `photo_scans` (migration 007, rows immutable):
  - `demo_sample`: four bundled lots in `frontend/public/samples/` with fixed item lists. The images are illustrations (labelled "Illustration, not a photo") and the counts are demo choices, one sample per band plus a paper lot. No model runs, so this works offline and is the stage default.
  - `vision_llm` (provider, fallbacks and saved answers updated in D31: Gemini when `GEMINI_API_KEY` is set): an uploaded photo is sent to a general-purpose vision model (Claude, `VISION_MODEL`, default `claude-opus-5-5`, low effort, structured JSON output) which lists item kinds and counts. Needs Anthropic credentials (`ANTHROPIC_API_KEY` or `ant auth login`); without them the API returns 503 and the UI says to use a sample. Its accuracy on real, messy lots is **unmeasured**: label it "not a trained or validated waste classifier" and never quote an accuracy figure.
- A lot cites its scan with `lots.photo_scan_id` (unique: one scan backs at most one lot). The server takes the estimate from the stored scan, not from the browser; a different `contaminationPct` sent alongside is rejected. Moving the slider after a scan turns it back into a manual estimate.
- Images are not stored; only their SHA-256.
**Why:** It shows the concept note's scan step without overclaiming. Counting items and comparing with a declared stream is simple enough to explain to a judge in one sentence, and the weakness is stated plainly: count is not weight, and only the visible top of a pile is seen. The pilot plan (weigh and label real lots) is how this would be validated.

## D25 — Change ledger, hooks and CI check for the final-round build
**Context:** The final-round build (Phase 9 in `docs/tasklist.md`) runs as Claude Code sessions and loops across several weeks. The team wants to review a list of changes with reasons rather than every diff, and wants guard rails so a loop can't push to `main` or rewrite applied migrations.
**Decision:**
- `docs/change-ledger.md` has one row per change: ledger ID, IST time, task and branch, files (each in backticks), what changed, why (task + decision ID), tests and result, claims affected, verifier, reviewer.
- `.claude/hooks/ledger-check.mjs` lists every file changed since the branch left its base (default `origin/main`) and fails if any file isn't named in backticks in the ledger. It runs as a Claude Code **Stop** hook (blocks the stop once, naming the files) and as the `change-ledger` GitHub Action on every pull request. `docs/reports/` and the ledger itself are exempt.
- A PostToolUse hook appends each Edit/Write to `.claude/edit-log.jsonl` (gitignored), a raw record that needs no cooperation from the model.
- `.claude/settings.json` denies pushes to `main`, force pushes, edits to `.env`, and edits to applied migrations 001-006 (D10). These are guard rails for agents, not a security boundary: a person can still do any of them.
- `CLAUDE.md` loads `docs/decisions-index.md` (one line per decision) instead of this 35 KB log; agents read a full entry before touching what it covers. The Ponytail plugin (DietrichGebert/ponytail) is enabled in project settings, so Claude Code offers to install it when the folder is trusted.
**Why:** Reviewing a ledger is faster than reading diffs, and making the check mechanical (hook + CI) means a skipped row is caught rather than trusted. The index cuts roughly 9,000 tokens from every session start.

## D26 — Earn-as-you-Sort payout split: flat part plus a purity premium, still simulated
**Context:** The final-round plan (M3) makes Earn-as-you-Sort concrete for waste pickers by splitting each payout into a flat value and a purity premium shared 40% picker, 40% generator, 20% platform. The credit spec (real rates, who funds the premium) isn't confirmed, and data-sources.md has no verified rate for any of it.
**Decision:**
- The payout total is unchanged from D20 (credits × ₹1.00 placeholder), so beat 1 and the rehearsal are unaffected.
- **Flat part** = the share of the payout that the lot would earn in the worst band (weight × the heavily contaminated factor, D16), paid to the collector. It doesn't depend on sorting quality.
- **Purity premium** = everything above the flat part, split 40% picker (the collector), 40% generator (`SYN-GENERATOR-01` until lots record a generator, T9), 20% platform. Rounded to the paisa, with the platform taking the remainder, so the parts always sum to the payout exactly. A heavily contaminated lot earns no premium.
- Stored in `stub_payout_shares` (migration 008): four rows per payout, `status = 'simulated'` only, immutable, and a deferred constraint trigger rejects a commit where a split payout's shares don't add up. Payouts recorded before 008 have no shares.
- The dashboard and narration label it "placeholder split … not a statutory or agreed rate". Never call the flat part a statutory, EBWGR or CPCB value.
**Why:** It shows who earns from better sorting without inventing a market price. Using the worst-band value as the floor reuses an existing placeholder instead of adding a new number. When the credit spec is confirmed, only the constants in `backend/src/payouts.js` change.

## D27 — Cleanup credits for low-value waste: deck and roadmap only
**Context:** On 2026-12-14 Sidh proposed a second credit track: Environmental Cleanup Credits for low-value or non-recyclable waste (wrappers, multilayer plastic, litter from sensitive sites), paid only on proof of delivery to an authorised facility, beside today's material credits. Research and spec: "Cleanup credits for low-value waste: research and spec" (Claude Doc, 2026-12-14); sources in data-sources.md.
**Decision:** Not built before the 26 Dec freeze (Sidh's choice, 2026-12-14). It appears in the deck as a problem statement and a roadmap line only. Revisit building a thin version only if T5's go/no-go on 16 Dec frees time. If it is ever built or described:
- Two ledgers with their own units (clean-equivalent kg vs kg received at an authorised end-of-life facility). Never add them into one total.
- A cleanup credit can't mature without a facility receipt; the receipt weight counts, not the collector's. A collected-vs-received reconciliation is the new check. Benford and roundness carry over; the socio-economic baseline (D13) does not, and no D14 detection rate applies to cleanup logs.
- No "sensitive location" or "environmental impact" multiplier with a number on it; at most a placeholder 1.0.
- Never call it an EPR certificate: only registered processors issue those (PWM Rules Sch. II para 11.5).
- Problem figures come from the Himalayan Cleanup 2024 report itself (item counts at 151 volunteer-chosen sites), never from press coverage, which misreports them (data-sources.md).
- Don't claim novelty for paying for low-value plastic: Himachal's ₹75/kg buy-back (2019) and the Kedarnath QR deposit refund already do. The new part is the audit plus escrow until delivery.
- Cement-kiln co-processing is energy recovery: say "responsible end-of-life", not "circular".
- Delivery evidence needs a custody trail and weighing, which SPEC lists as out of scope. Any demo uses a labelled simulated receipt.
**Why:** The problem is real and documented, and it strengthens the inclusion story, but the verification it needs is exactly what the MVP can't show, and the 12 days to freeze already hold T3–T11.

## D28 — Own-history check: what it catches, and what may be claimed
**Context:** D14 says moderate whole-ward over-reporting isn't reliably caught, because the cross-ward baseline is limited by how much wards differ from each other, and names "compare each ward with its own history" as the next step. T4/T5 built and tested that, time-boxed, with a go/no-go judged on held-out seeds.

**Decision:**
- **The check (`history`, `audit-engine/chhanni_audit/history.py`).** For each ward, the audit window's mean daily tonnage is compared with a forecast: the mean of the ward's 3 most recent preceding windows of the same length. A city-wide shift (season) is removed with a median across wards. The noise scale comes from replaying the same forecast on the ward's own past, pooled across wards by trips per window. It is one-sided (over-reporting only, as D13) and is a fifth column in the one joint BH correction at q = 0.01. It needs at least 4 complete earlier windows; otherwise it is not a test, so every existing result (D14, the demo) is unchanged.
- **It works per reporting unit in `ward_tonnage_logs`, i.e. per ward.** The schema has no collector field, so "per collector" would need one; the function is the same with a different grouping key.
- **Synthetic history** (`synthetic.HistoryParams`): 6 earlier 28-day windows. Each ward's genuine level moves by `drift_sigma` on the log scale per window. The main setting is 0.05: a typical (1 SD) window-to-window variation of about 5%, so many windows move more than that. Both "wobble around a level" and "wander" (random walk) are modelled. This stability is a synthetic choice. No verified figure for how stable real ward tonnage is exists in `docs/data-sources.md`. The generator also has the shape the check assumes: lognormal ward shifts, a city-wide shift shared by all wards, steady noise, and a tamper that is a clean step at the window edge. So, like the baseline (D13), the check partly recovers the generator by construction. Not modelled: ward-specific seasonality or trends, heavy-tailed shocks, boundary or beat changes, missing windows, and over-reporting that ramps up gradually (it would leak into the history windows and look partly persistent). The random-walk and stability sweeps cover some of this; a gradual ramp is not evaluated.
- **Go/no-go criteria** were written into `run_history_eval.py` and committed (e30d539) before the held-out seeds 6000–6099 were run: G1 history false-flag rate ≤ 1% on clean wards in every setting with drift ≤ 0.10 under both drift models; G2 full-audit false-flag rate ≤ 1%; G3 single-ward ×1.5 caught ≥ 80%. **Result: GO.** 100 runs per row, `data/synthetic/synthetic_history_report.{json,txt}`, regenerated byte-identically with a different worker count.
  - Main setting, single ward: ×1.5 caught 94% (Wilson 95% 87.5–97.2%) vs 21% by the cross-ward baseline alone in the same runs; ×1.3 36%; ×1.2 9%; ×1.1 0%; ×2.0 100%. Four wards at once at ×1.5: 97.8%.
  - False flags: the history check flagged 0 of 4,000 clean-ward audits in the main setting, and at most 6 of 3,900 (0.15%) in any setting (random walk, drift 0.20). The full audit, including the existing baseline's occasional false alarm (D13), flagged 1 of 4,000 in the main setting and at most 7 of 3,900 anywhere.
  - It depends on stability (drift_sigma, 1 SD per window). At 0.02: ×1.3 caught 90%. At 0.10: ×1.5 caught 36% (full audit; history check alone 25%). At 0.20: 19%. Random walk at 0.05: ×1.5 caught 92%.
  - Over-reporting present through the whole history: 0% by this check (it only sees change). The cross-ward baseline still caught 15% in those runs.
- **What the deck and demo may claim:** "Each ward is also compared with its own past. In synthetic tests where a ward's genuine month-to-month tonnage typically varies by about 5%, a ward that starts reporting 1.5× its usual amount is flagged in about 94% of runs, and this check raised no false flags in 3,900 clean-ward audits. Where wards typically vary by about 10%, that falls to about 1 in 3." The stability condition must be said every time. Never claim:
  - that moderate over-reporting is caught unconditionally;
  - anything reliable at ×1.3 or below;
  - that it catches a ward that has always over-reported;
  - that a flag proves inflation. A genuine local jump, such as a new market, a changed beat or a local festival, looks the same. A flag holds credits for inspection (D17).
- **Not in the live demo yet.** The backend sends the engine only the audit window (`service.restrict_window`), and the demo DB holds one 28-day window. Showing it live needs seeded history, the service passing earlier rows, and a UI label. That is a separate follow-up task, with no migration needed.

D27 is the cleanup-credits entry on a parallel branch (PR 3); the number is reserved, not skipped.

**Why:** It addresses the one gap D14 admits, with a test that is honest about its own limits. Pre-registering the criteria and publishing the stability sweep next to the headline means a judge can't break the claim by asking "what if wards aren't that stable?": the answer is already on the slide.

## D29 — Own-history check in the live demo: seeded past, daily totals, and a "phantom trips" injection
**Context:** D28 left the check out of the live demo. The demo DB held one 28-day window, the service sent the engine only that window, and the only over-reporting tamper (`inflate`) edits existing rows, which the append-only demo log never does (D18).

**Decision:**
- **Seeded past.** `npm run db:seed` and **Reset demo** now also seed 6 earlier 28-day windows of SYNTHETIC trip rows, using the engine's `generate_history` with the D28 main setting. For seed 2026 that is 883,865 rows (2026-01-19 to 2026-07-05), beside the window's 147,206. They're inserted after the window's rows, so the window keeps ids 1..N. Use `--no-history` to skip them. Reset takes about 11 s, up from about 10 s; measured in the cloud container, not the stage laptop.
- **Default audit = the latest 28 days** (`AUDIT_WINDOW_DAYS`). With only `periodEnd`, it is the 28 days ending there. Known edge: Node splits the past at the requested start, while the engine starts the window at its first day with entries. If that first day were empty, the past windows would shift by a day. Synthetic data has entries every day, so the demo can't hit this. Older rows are never audited as the window. Node sends them as ward-day totals (`history_daily`: ward, day, summed tonnage, entry count), so a full audit sends about 6,700 extra small rows instead of about 880k trips. The engine gives the same p-values either way (tested). `/api/meta` `logWindow` is now the audit window; the new `logRange` covers the whole log.
- **Injections go only into the audit window**, sized from its rows.
- **New demo tamper `pad`** (add mode, spread only, default 0.5): phantom trips copied, with ±10% jitter, from the ward's own loads. It adds about 50% to the ward's total. On the D28 held-out seeds 6000–6099 (`data/synthetic/synthetic_history_demo_report.txt`):
  - caught 94% by `history`, 22% by the cross-ward baseline, and 0% by Benford, roundness and single-day spikes;
  - clean-ward false flags 0.0%.
  - With history on, the beat-2 default `fabricate/spread` (+43% tonnage) also fires `history` in 88% of runs. It *is* over-reporting, so that is correct, but the beat-2 narration uses `round/spread`, which `history` never flagged.
- **Rehearsal** (`npm run demo:rehearse`) adds a last step after the clawback: `pad` into SYN-W16 (a ward with no lots) and a re-audit. SYN-W16 is flagged by `history` alone: 2,726 rows, "1.63× its own forecast". Three runs in a row gave identical results.
  - The 1.63× is reported against forecast, which also moves with normal variation. Never present it as the size of the fraud; the injection added about 50%.
  - With 5 checks the BH correction runs 200 tests, so beat 2's q is now about 6.7 × 10⁻⁴⁶. D19 and D20 quoted 5.4 × 10⁻⁴⁶ for 4 checks; the run sheet is updated.
- **Dashboard:**
  - the check is labelled "Jump vs its own past months", with the ratio to forecast and "A genuine local change looks the same, so inspect before confirming";
  - the tampering menu has "Phantom trips copied from its own loads (+50%)";
  - the fine print carries the D28 claim with its stability condition.

**Why:** It makes D28 visible on stage with the honest version of the fraud: extra trips that look real, which the digit tests can't see. That shows why the second layer exists. Sending daily totals keeps each audit as light as before. Seeding real trip rows, rather than storing only totals, keeps one log table with one meaning (D12: one row = one trip).


## D30 — Stage hardening: fast checked reset, offline mode, one-port dashboard, wider rehearsal
**Context:** T3/T11 (M4). Before this, **Reset demo** regenerated about 1M synthetic rows (about 14 s in the cloud container), an upload on a dead venue network could hang for up to about 30 minutes (SDK defaults: 10-minute timeout, 2 retries), the stage needed a Vite dev server in a fourth terminal, and the rehearsal skipped the photo scan.

**Decision:**
- **Fast reset, checked.** The demo only ever adds to the seeded data, so reset now truncates the demo-activity tables (ids restart, so "flag #1" holds), deletes trip rows after the seeded ones and rewinds the id sequence. It then compares an md5 fingerprint of every ward and seeded trip row with the one stored at seed time (migration 009, `demo_seed_state`). It falls back to the full reseed if there's no record, if the last seed wasn't the demo request, if the engine's Python sources changed since, or if the fingerprint differs. Either way the result is the clean seed-2026 dataset. About 0.6–0.9 s instead of about 14 s (cloud container, not the stage laptop). Same endpoint and button; `npm run demo:reset` does it without the API (`-- --full` forces a reseed). A test checks that the audit, the injected rows and flag #1 after a fast reset match those after a full seed.
- **Offline mode.** `PHOTO_UPLOAD=off` in `.env` refuses uploads before any model call, and the dashboard greys out the button and says to use a sample. With uploads on, the vision client uses a 20 s timeout (`VISION_TIMEOUT_MS`) and no retries. A dead network now gives a 503 "use a sample lot instead" in well under a second; a network that never answers times out at 20 s. The four samples never needed the network (D24).
- **One port.** If `frontend/dist` exists (`npm run build`), `npm start` serves the dashboard at http://localhost:4000 as well as the API, so the stage needs no dev server. The Vite dev server still works as before.
- **Rehearsal.** `demo:rehearse` now runs a preflight (all migrations applied, Python engine answers, upload refused at once in offline mode). Each run adds a photo-scan step (the four samples give 2.63 / 5 / 15 / 45 % and clean / clean / mixed / heavily contaminated), and runs after the first must take the fast reset. At the end it reports whether the stage API is up on :4000 and serving the dashboard. `--check-upload` sends one 1-pixel image to the vision model (needs credentials and network; one API call).
- **Verified with the network removed:** run in a Linux network namespace with no outside network, two rehearsal runs passed, and an upload with a dummy key returned the 503 in about 0.1 s.

**Why:** On stage the failure modes are a slow reset, a hanging spinner and a missing terminal, not the statistics. None of this changes what the audit does or what may be claimed; no new figures.

## D31 — Gemini as the photo-upload vision model; fast fallbacks and saved answers
**Context:** The team has no Anthropic API credit, so the D24 upload path (Claude) can't run on stage. Google AI Studio gives a free Gemini API key. The upload must never crash or hang the demo: on any failure it has to point to the offline samples within seconds.
**Decision:**
- **Provider.** `VISION_PROVIDER=gemini|claude` if set; otherwise Gemini when `GEMINI_API_KEY` is set, else Claude (unchanged from D24). Default Gemini model `gemini-3.5-flash-lite` (`GEMINI_MODEL`), a stable model that Google's models page recommends for new projects. Flash-Lite rather than Flash because free-tier request limits observed for Flash-Lite are much higher (see below). Same prompt, same seven categories, same polymer-name filter (D2), same item-count method (D24); Gemini gets the schema as `responseSchema` with `responseMimeType: application/json`, and our own checks still validate every item.
- **Call.** Plain `fetch` to the REST `models/{model}:generateContent` endpoint with the key in the `x-goog-api-key` header; no SDK dependency. One attempt, no retries, aborted after `VISION_TIMEOUT_MS` (default 20 s, D30), which bounds connect, headers and body.
- **Failures are 503s that name the samples:** no or invalid key (Google answers 400 `API_KEY_INVALID`, checked against the live endpoint with a dummy key), 401/403, rate limit 429, other HTTP errors, a blocked photo, no text, unreadable JSON, no network, timeout. After a 429 the backend stops calling Gemini for Google's `RetryInfo` delay (60 s if none, at most 5 min), so further uploads fail instantly instead of spending quota. A non-waste photo stays a 400.
- **Saved answers.** The item list a model returned for an exact image (SHA-256 of the uploaded bytes, model and prompt version) is saved in `backend/.vision-cache/` (gitignored; `VISION_CACHE_DIR`, `off` to disable). The same photo uploaded again is scored from the saved answer with no network and no quota, for any declared stream, and the label says "saved answer for this exact photo from <date>, not re-asked". It survives demo resets. Each such scan is still a new `photo_scans` row with the real model name. Non-waste answers are never saved. The dashboard re-encodes uploads to JPEG in the browser, so a saved answer is found again only when the same browser on the same laptop encodes the same file the same way: check that the activity log says "saved answer" during the rehearsal.
- **Labels.** The source label names the provider and model: "Item list from a general-purpose vision model (Gemini, gemini-3.5-flash-lite): not a trained or validated waste classifier". Accuracy stays unmeasured (D24); no accuracy figure may be quoted. `/api/meta` reports provider and model; `demo:rehearse -- --check-upload` names them and uses one request of the quota.
- **Tests never reach Google:** `npm test` drops any keys from the environment and turns saved answers off; Gemini is stubbed or pointed at a local dead or silent port.
- **Free-tier facts (checked 2026-12-15).** Google's pricing page: free-tier input and output are "Free of charge", and free-tier content is "Used to improve our products: Yes" (paid: No). Paid Standard price for 3.5 Flash-Lite: $0.30 per 1M input tokens (text / image / video / audio), $2.50 per 1M output. Google no longer publishes free-tier request limits; its rate-limits page says to read them in AI Studio, that limits apply per project, not per key, and that daily quotas reset at midnight Pacific time (13:30 IST). Third-party readings from AI Studio (Oct–Nov 2026, not official) give about 15 requests per minute and 500 per day for Flash-Lite, and 5 per minute and 20 per day for Flash. Read the live numbers in AI Studio before the final.
**Why:** Gemini's free tier makes the live upload possible at no cost; the fast failure paths and saved answers make sure that a quota, a key or a venue network problem costs at most one 20 s wait on stage. Because free-tier uploads may be used by Google to improve its products, only photos of waste lots, never people or documents, should be uploaded.

## D32 — Security hygiene: loopback bind, operator token, patched dependencies, one photo per lot, fixed audit window
**Context:** T16, the "two-hour hygiene" fixes from the 15 Dec weakness review (items 7, 8, 13). The API listened on every interface with no auth on reset, inject or flag routes; `npm audit` reported body-parser (high), qs (moderate) and vite advisories; `photo_scans.image_sha256` was not unique, so one clean photo could back many lots through new scans; and `/api/audit/run` accepted any window although D14 says the rates hold only for the default 28 days.
**Decision:**
- **Bind.** The API listens on `127.0.0.1` (`HOST` overrides). A non-loopback `HOST` without `DEMO_TOKEN` refuses to start. A bad `PORT` is an error, not a silent 4000. The Vite proxy targets 127.0.0.1:4000.
- **Operator token.** With `DEMO_TOKEN` set (16+ characters), the routes that change audit or escrow state need it in `x-demo-token`: demo reset and inject, flag inspect / confirm / clear, escrow cycle, audit run. Missing or wrong → 401 before any data is touched. Reads and the collector routes (quote, scans, lots) stay open; collectors would have their own identity in a real system, which is out of scope. The dashboard asks for the token once per browser (localStorage) when `/api/meta` says it is required. Without `DEMO_TOKEN` the routes are open to this machine only. This is a demo safeguard, **not authentication**: no users, roles or audit trail of who acted.
- **Dependencies.** `npm audit fix` without `--force` in both packages (body-parser 2.4.0, qs 6.17.2, vite 8.4.4); 0 advisories on 20 Dec 2026.
- **One photo, one lot.** Migration 010 adds `lots.photo_image_sha256`, set by a trigger from the cited scan, with a partial unique index. Scans stay repeatable (an unused photo may be scanned again; D31 saved answers unchanged); a photo that already backs a lot is refused at upload with 409 before any model call. Illustrated samples have no hash and stay reusable. It matches exact bytes only: a re-saved, re-encoded or re-taken photo passes, and staged photos are not detected. Say "the same photo file cannot back two lots", never "photos cannot be reused".
- **Fixed audit window.** `POST /api/audit/run` takes no period; any `periodStart` / `periodEnd` is a 400. The window is the latest 28 days (D14, D29). `runAudit()` still accepts a period for tests and offline analysis.
**Why:** Each is cheap and removes a way to break or game the demo on a shared venue network, without changing what the audit does or adding any figure. What remains (no real auth, typed-in weights, slider path, staged photos, ward-level flags) is listed in the weakness review and stays a stated limitation.

## D33 — Simulated MRF-receipt reconciliation per lot
**Context:** Weakness review items 1 and 12 (15 Dec): the weight a collector types in for a lot was never checked against anything, so the lot that earns the credit was the one thing the audit never saw. The real fix is reconciliation against what the materials recovery facility (MRF) weighs in. We have no MRF, weighbridge or custody trail (SPEC "Out of scope"), so the receipt is simulated.
**Decision:**
- **Receipt.** `mrf_receipts` (migration 011): at most one per lot, immutable, `source = 'simulated'` and `data_origin = 'synthetic'` only (CHECK constraints). `POST /api/lots/:id/mrf-receipt { receivedKg, receivedAt }`, operator-token route (D32). It stores the reconciliation as computed then: declared kg, received kg, shortfall % = (declared − received) / declared, the tolerance in force, and the outcome.
- **Tolerance.** `MRF_TOLERANCE_PCT = 5`: a **placeholder**, labelled "placeholder tolerance, not a weighbridge or regulatory standard" in `/api/meta` and the UI. Exactly 5% short passes; more is flagged. One-sided like the baseline (D13): receiving more than declared never flags.
- **Short receipt → lot-level flag.** A receipt more than 5% short opens an `audit_flags` row with `check_type = 'mrf_receipt'`, `lot_id` set and no audit run (CHECK `audit_flags_scope`: ward flags need a run and no lot; receipt flags need a lot and no run). Its period is the lot's IST scan date. It goes through the D17 workflow and the migration-005 integrity rules (re-created in 011 to freeze `lot_id` too), but it **covers only its own lot**, never the ward.
- **Release needs the receipt.** `matured → tradable` now also needs the lot's receipt to exist. A short receipt holds through its flag; clearing the flag lifts the hold.
- **Dashboard.** The scanner records a receipt right after the scan (default "MRF receives the declared weight"; "20% less" is a demo choice, not a measured figure; or "later"). The ledger has an **MRF receipt** column with "matches / 20% short" buttons for lots still awaiting one, and inspect / confirm / clear for a receipt flag.
- **Rehearsal.** Receipts are recorded (matching) right after the two scans, so ward flag #1 is unchanged; a later step scans a 200 kg lot whose receipt says 160 kg, checks only that lot is held, and claws it back.
**Why:** It shows the mechanism that closes the "what stops a collector lying about their own lot?" gap with the smallest honest build. What it does not do, to say plainly: the received weight is typed in by the operator, not read from a weighbridge; a collector and an MRF who agree on a false weight pass; contamination is not re-checked at the MRF; and 5% is our choice, not a standard.

## D34 — Confirm claws back only the credits the inspector names
**Context:** Weakness review item 11: `confirmFlag` clawed back every pending or matured credit in the flagged ward and period. One fraud wiped every honest collector's credit there, which contradicts the inclusion pitch. A ward-level statistical flag can't say which lot is at fault.
**Decision:** `confirmFlag(client, flagId, { creditIds })`, API body `{ creditIds: [...] }`, required (400 without it; an empty list is allowed and claws back nothing). Each named credit must be pending or matured and held by this flag, or the call changes nothing and returns 400 naming the bad ids. Only the named credits are clawed back, each citing the flag. The flag becomes `confirmed`, so it stops holding the others; they mature and release normally unless another open flag still holds them. Still one SQL statement (validation inside it), so no escrow cycle can see the flag confirmed before the named credits are clawed back. The dashboard's **Confirm** opens a picker of the credits the flag holds, with each one's MRF receipt status, and nothing ticked by default. A receipt flag's confirm in the ledger names its own credit.
**Why:** The inspector, not the statistics, decides which lots were part of the fraud. The flag still holds everything in the ward and period until then, so nothing can trade on questioned data. Limit: the inspector's choice is not evidenced or recorded beyond the clawback itself; collector-level flags remain the post-final fix.

## D35 — Every lot enters its ward's tonnage log
**Context:** Weakness review item 1 and the handover audit: lots were written to `lots` only, while the audit reads only `ward_tonnage_logs`, so the lot that earns the credit was never in the data the audit checked.
**Decision:**
- Migration 012 adds `lots.log_entry_id` (NOT NULL, unique). A `BEFORE INSERT` trigger on `lots` writes one trip row for every lot (D12: one row = one delivery): the lot's ward, its IST calendar scan date, its weight in tonnes rounded to 3 decimals (1 kg resolution; a lot under 0.5 kg logs as 0, which the digit tests skip), `is_injected_tamper = false`. Callers can't supply the link, and a lot's ward, weight, scan time and link are fixed after creation. Existing lots were backfilled. The link lives on `lots`, so `TRUNCATE lots … CASCADE` in the reset never reaches the seeded log; lot rows come after the seeded ids, so the fast reset (D30) deletes them.
- **The audit window ignores lot rows** when it finds the log's last date, so a lot scanned after the synthetic log ends (the +30-day step) can't drag the window onto empty days. Lots inside the window are audited with everything else; history (D29) includes earlier ones as daily totals.
- **Demo injection leaves lot rows out** of its sizing and draw, so beat 2 injects the same 144 rows whatever lots were scanned first. Checked: with the SYN-W27 beat-1 lot in the window, beat 2 still gives q ≈ 6.7 × 10⁻⁴⁶ and 79 hints, identical to before. Without this exclusion the lot row changed the draw and q became about 1.0 × 10⁻³⁵.
- A test scans 30 lots of 10 t into one small synthetic ward on one day; the audit flags that ward and holds those credits.
**Why:** It makes "the audit checks the data behind each credit" true at the lot level. What it doesn't do: at demo scale a few lots among thousands of trips can't move a ward's statistics, so a collector's moderate over-declaration is caught only by the MRF receipt (D33), not by the ward audit. Typed lot weights are usually round numbers, so many real lots would raise the round-number test; a real deployment would audit lots per collector instead (post-final).

## D36 — Dashboard look: an inspector's ledger, bundled fonts
**Context:** Sidh asked for a UI polish pass before the feature freeze (T20). The dashboard worked but read as a default template: system font, uppercase tracked labels, 700-800 weights, a mix of pill shapes, off-grid spacing, and the ledger table clipped its last columns at projector widths.
**Decision:**
- CSS and fonts only. No component, wording, route or behaviour changes, so the run sheet and rehearsal are untouched; every honesty label (synthetic banner, simulated clock, placeholder tags, simulated receipt/payout) keeps its place and stays visible.
- IBM Plex Sans for the interface and IBM Plex Mono for quantities (credit figure, q values, clock, weights, timestamps), via `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono` (OFL). They are bundled into `frontend/dist` by Vite, not loaded from a CDN, so the offline stage mode (D30) still renders them.
- Quiet graphite neutrals, the existing green as the only accent, status colours unchanged in meaning; one chip shape (6 px) for band, state and flag labels; 4 px spacing grid; weights 400-600; sentence-case headers; `em` shown as weight, not italics; a left rule marks held, flagged and clawed-back rows in addition to their tint and text.
- The two columns are now equal width (was 1 : 1.15) so the escrow ledger fits all nine columns at 1600 px.
**Why:** Judges read the screen from a projector; one type family with mono figures and calmer chrome makes the credit figure, the flag and the q value the things that stand out. Bundled fonts keep the no-network stage promise.

## D37 — CI runs the test suites and the dashboard build
**Context:** Sidh's item 4 before the freeze: CI ran only the ledger check (D25), so a pull request could break the engine, the backend or the dashboard build and still show green.
**Decision:**
- New workflow `.github/workflows/ci.yml`, on every pull request and every push to `main`, three parallel jobs: audit-engine `pytest`; backend `npm test` against a `postgres:17-alpine` service container (the local `docker-compose.yml` credentials, not secrets; tests still run on the separate `chhanni_test` database), with Python 3.13 and `audit-engine/requirements.txt` installed and `AUDIT_ENGINE_PYTHON` pointed at it because the API calls the engine as a subprocess (D18); and the frontend `npm run build`.
- No secrets and no network models: `scripts/run-tests.js` already drops vision keys, `DEMO_TOKEN` and the saved-answer cache (D31, D32). Read-only permissions; a newer push cancels the older run on the same ref; job time limits 15 / 20 / 10 minutes.
- Not in CI: `demo:rehearse` (needs a full seed of ~880k rows and the ~11 s reset, D29/D30; it stays a stage-laptop and pre-merge step) and the multi-seed detection report (minutes, writes files). Python 3.13 and Node 22 are pinned in CI; the stage laptop's versions are not checked here.
- No app code, schema, route or wording changes.
**Why:** A red check on the pull request is cheaper than finding a broken suite on the stage laptop. The rehearsal is left out because a slow, data-heavy step that flakes would train everyone to ignore a red CI.

## D38 — Dashboard layout: beats side by side, ledger full width
**Context:** Sidh asked for an unslop polish pass (T22). The feature check after PR 10 found the escrow ledger still cut off at 1440 and 1100 px (Matures, History and MRF receipt needed sideways scrolling), the activity log calling the `pad` injection "fabricated" although its trips are copied from the ward's own loads, the upload hint naming Claude on machines without `GEMINI_API_KEY`, and a console 404 from `/api/audit/latest` before the first audit.
**Decision:**
- Layout: Scan a lot and Audit the ward logs stay side by side from 1100 px (1 : 1.08, so the five-column audit table fits); the escrow ledger and the activity log run full width below them. Below 1100 px everything stacks as scan, audit, ledger, activity. A flagged ward's flag cards sit in a full-width row under the ward instead of inside the Result column, which now says "Flagged · N check(s) below". Header clock and Reset share one height; the tampering controls get their own row under a sentence-case label.
- Wording: the activity log names each injection kind (`round` rounded phantom entries, `fabricate` fabricated phantom entries, `pad` phantom trips copied from the ward's own loads). The upload hint names Gemini when it is the provider; when the backend would fall back to Claude without a key it says no `GEMINI_API_KEY` is set, that Claude needs its own sign-in, and that the samples always work. `/api/meta` adds `photoUpload.keySet` (whether the chosen provider's key is in the environment; Claude's `ant auth login` is not visible to it).
- `GET /api/audit/latest` returns 204 (no body) instead of 404 when no audit has finished, so a normal state no longer logs a console error. Clients map 204 to "no audit yet".
- Everything else from D36 stands: no new colours or fonts, honesty labels (synthetic banner, simulated clock, placeholder tags, simulated receipt and payout) keep their wording and stay visible, demo flow and rehearsal unchanged.
**Why:** The ledger is where beat 2 lands (Held, clawed back, tradable), so it must be readable in full at projector widths without scrolling; wording on screen must match what the code does (CLAUDE.md honesty rules).


## D39 — SWM stream, picker ID and a printable QR label per lot (pointer, not custody)
**Context:** Tasklist T7 (S2) and T8 (S1): lots should record the SWM Rules 2026 source stream and the waste picker who brought them, and each lot should get a printable QR label. SPEC lists a "QR-tagged physical custody trail" and portal linkage as out of scope, so this must stay a label.
**Decision:**
- Migration 013 adds `lots.swm_stream` (one of `wet`, `dry`, `sanitary`, `special_care`, the four source-segregation streams named in the PIB release on the SWM Rules 2026, docs/data-sources.md; default `dry`, the stream recyclables travel in) and `lots.picker_id` (optional; 3-32 upper-case letters, digits, hyphens). The API trims and upper-cases the picker ID and refuses anything else with a 400 before writing. Banding and pricing ignore the stream: it is recorded and shown, nothing more.
- The picker ID is a **synthetic ID typed by the operator** (dashboard default `SYN-WP-0001`), not checked against any registry, ULB list or portal. Wording: "synthetic picker ID typed at scan; not checked against any registry or portal". No claim of SWM-portal linkage.
- When a lot has a picker ID and no `collectorRef`, the simulated payout goes to the picker ID (D26 already treats the picker as the collector). An explicit `collectorRef` still wins. API calls without a picker ID behave exactly as before (`SYN-COLLECTOR-01`).
- `lot_code`, `swm_stream` and `picker_id` are fixed at creation by a trigger (row-level guard, same scope as D9, not a security boundary), so a printed label can't come to point at a different record.
- **The QR label** is drawn in the browser (npm `qrcode`, MIT, bundled, works offline per D30) on a new page `/lot/<lot code>`, opened from the ledger's lot link or "Print QR label" after a scan. It encodes that page's URL. The page shows the label (lot code, ward, stream, picker ID, declared kg, band, scan date on the demo clock, the label note) and, not printed, the lot's current record from read-only `GET /api/lots/by-code/:code` (credit state, holds, MRF receipt, payout recipient). A lookup box takes a typed code or a pasted label URL. `Print label` prints only the label.
- Label note, shown on every label: "QR label: a pointer to this lot's record in the demo database, not a custody trail, seal or certificate". The URL resolves only where the dashboard is reachable; on stage (API on 127.0.0.1, D32) that is the demo laptop, so a judge's phone can decode it but not open it. No camera scanning in the dashboard (BarcodeDetector is missing on Windows desktop Chrome).
**Why:** It shows how a physical lot ties back to its credit and the audit outcome in one scan, which is the useful half of a custody trail, without building or implying the other half (who held the bag between pickup and MRF). The stream and picker fields line the lot record up with SWM 2026 vocabulary at the cost of two columns.
**What may be claimed:** "Each lot carries a printable QR label that opens its record: credit, escrow state, audit holds, simulated MRF receipt." Not: tracking, custody, tamper-evidence, registry-verified pickers, or SWM-portal integration.

## D40 — Cleanup credits for low-value waste: a thin, switchable build (supersedes only D27's "not built")
**Context:** On 2026-12-21 Sidh asked to "work on features left all simultaneously", which includes the cleanup-credit track D27 had kept to the deck. Feature freeze is 26 Dec, so it had to be small, switchable on stage, and leave beat 2 and the rehearsal exactly as they were. D37–D39 and migration 013 belong to parallel branches (PR 11, PR 12, the QR/picker-ID thread), so this is D40, T25 and migration 014.
**Decision:** Every rule in D27 stands; only "not built before the freeze" is replaced.
- **Own ledger, own unit.** Migration 014 adds `cleanup_lots`, `cleanup_receipts` and `cleanup_credits`. The unit is *kg received at an end-of-life facility*. It is never summed with clean-equivalent kg, in the API or the dashboard. Cleanup lots write nothing to `lots`, `credits`, `stub_payouts` or `ward_tonnage_logs`, so the audit window, beat 2 (q ≈ 6.7 × 10⁻⁴⁶, 144 rows) and every rehearsal step are unchanged.
- **No receipt, no credit.** A cleanup lot starts `awaiting_receipt` with no credit kg. A simulated facility receipt (typed in, `source = 'simulated'`, immutable, one per lot) counts the **received** weight × site factor. The site factor is a fixed placeholder 1.0 (a CHECK holds it there); no sensitive-site or impact multiplier.
- **Reconciliation.** Received more than 5 % short of collected (the D33 placeholder tolerance, reused) moves the credit to `held` with no kg: the waste may have been dumped on the way. The operator then marks it `verified` (receipt weight counts) or `rejected` (nothing counts). Within tolerance it goes straight to `verified`. States: `awaiting_receipt → verified | held`, `held → verified | rejected`; `verified` and `rejected` are terminal. A trigger refuses any move without a receipt and any verified kg other than receipt × factor (not a security boundary, as D9).
- **Not audited yet.** Cleanup lots don't enter the ward tonnage log, so Benford, roundness, baseline and own-history checks don't see them. D27's "Benford and roundness carry over" is a roadmap line, not a shipped check, and no D14 or D28 detection rate applies.
- **No money.** No payout rate is set; no ₹ figure is shown. Cleanup credits aren't tradable and have no market.
- **Facilities:** cement-kiln co-processing (labelled energy recovery), waste-to-energy plant, registered recycler that takes this waste. Labelled "responsible end-of-life", never "circular" (D27).
- **Wording the dashboard and deck must keep:** "Separate ledger · simulated"; "Not an EPR certificate: only registered processors issue those"; "Simulated facility receipt: weight typed in for the demo, not from a weighbridge"; "No payout rate is set"; "not in the ward tonnage log, so the statistical checks do not cover them yet".
- **Switch:** on by default; `CLEANUP_CREDITS=off` in `.env` removes the `/api/cleanup*` routes (404) and the dashboard panel. Collection (`POST /api/cleanup/lots`) is open like `POST /api/lots`; receipt and resolve are operator routes (D32). Reset demo truncates the three tables.
**Why:** It makes the D27 mechanism visible (pay only on delivery, check collected vs received) without touching the audit or escrow that the two beats rely on, and it can be switched off if it crowds the stage. No new figures: every number in it is a labelled placeholder or a synthetic demo input.

