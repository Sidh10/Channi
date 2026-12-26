# Chhanni

Quality-weighted recycling credits with a statistical audit layer, built for WasteChakra 2026 Round 2 (Team TREX).

A lot is banded by contamination (clean / mixed / heavily contaminated) and priced into credits. Credits wait in escrow while a statistical audit checks the ward's reported tonnage log with five checks: Benford first-digit test, round-number excess, socio-economic baseline, single-day spikes, and the ward's own history (the latest window against its past windows, decisions.md D28, D29). The audit window is fixed at the latest 28 days; the API refuses any other window (D14, D32). A flag holds the credit. An inspector confirms the flag and names which held credits to claw back (the rest are released), or clears it (which releases them; D34). Every lot is also a trip entry in its ward's log, so lots dated inside the audit window are audited with it, though a few lots can't move a ward's statistics (D35), and a credit needs a simulated MRF receipt before it can trade: one more than 5% (placeholder) under the declared weight holds that lot alone (D33). The band is declared at handover; one lot in five (placeholder rate) without a photo is drawn at random, from a hash of its random lot code, for a spot check of that band, and its credit can't trade until the check is recorded. A check that finds a worse band than declared holds that lot alone (D47). The same lot entered twice within 10 minutes is refused unless the operator marks it as a different lot (D46).

**Honesty notes:**
- All ward, log and lot data is **synthetic**. It is calibrated to one verified figure, the CRDT/IIT Delhi 11,862 TPD (`docs/data-sources.md`).
- The contamination "scan" is a rule-based placeholder, not a trained model. A photo scan (illustrated sample lots, or an uploaded photo read by a general-purpose vision model) can set the contamination estimate, by item count rather than weight; its accuracy on real lots is unmeasured (`docs/decisions.md` D24). A small test on 21 web photos, labelled by eye, is in `data/photo-scan-eval/RESULTS.md`; it is not a validation (D43). It is a spot check, not a measurement: a photo shows only the top of a lot, so for a dense pile or a distant shot a person checks the photo and sets the estimate by hand (D45). Uploads use Gemini when `GEMINI_API_KEY` is set (free key from Google AI Studio; default model `gemini-3.5-flash-lite`). Claude (`ANTHROPIC_API_KEY` or `ant auth login`) is an optional alternative, and `VISION_PROVIDER` forces one. With no key an upload returns a "use a sample" message at once; any other failure does so within 20 s, and the samples work offline (D31). The same photo file cannot back two lots (D32).
- Quality factors, band cut-offs, the 28-day hold, the payout rate, the 5% MRF-receipt tolerance and the 1-in-5 spot-check rate are labelled placeholders. The MRF receipt is weight only, typed in for the demo, not read from a weighbridge; it never checks quality. The spot check is simulated too: the operator types the inspector's estimate.
- Lots are graded as handed over by a collector, picker or bulk generator. The design does not assume households segregate their waste; mixed waste simply earns the flat, worst-band part.
- Payouts are a sandbox stub: no money moves. The flat / purity-premium split (40 / 40 / 20 picker / generator / platform) is a placeholder design (decisions.md D26); who funds the premium is not agreed yet. Chhanni earns MCD no revenue: what it offers MCD is avoided disposal cost for cleaner lots and auditable data. Credits here are not EPR, EBWGR or RDF certificates, and nothing is tokenised.
- Each lot records its SWM Rules 2026 source stream (not used in pricing) and an optional **synthetic** picker ID, not checked against any registry or portal. Its printable QR label (`/lot/<lot code>`) is a pointer to the lot's record, not a custody trail (decisions.md D39).
- What the audit does and doesn't catch is in `docs/decisions.md` D14. In short, it does **not** reliably catch moderate over-reporting.

## Run it

Windows, Node 22.9+, Python 3.11+. First time: `copy .env.example .env`, `cd backend && npm install`, `cd frontend && npm install`, then in `audit-engine/` run `python -m venv .venv` and `.venv\Scripts\python.exe -m pip install -r requirements.txt`. On Linux or macOS use `cp` and `.venv/bin/python`; `embedded-postgres` will not run as root, so there use a system Postgres with the `.env` credentials.

| Terminal | Command |
|---|---|
| 1 | `cd backend && npm run db:start` (Postgres 17 via `embedded-postgres`, no Docker) |
| 2 | `cd backend && npm run db:migrate && npm run db:seed && npm start` (API on :4000) |
| 3 | `cd frontend && npm run dev` (dashboard on http://localhost:5173, proxying `/api` to 127.0.0.1:4000) |

Or build the dashboard once (`cd frontend && npm run build`) and skip terminal 3: `npm start` then serves it on http://localhost:4000 too (decisions.md D30). The API listens on this machine only (127.0.0.1); setting `HOST` to another address is refused unless `DEMO_TOKEN` is set. Optional `DEMO_TOKEN` (16+ characters) in `.env` guards reset, inject, flag, escrow, audit-run and MRF-receipt routes, and the dashboard asks for it once. It is a demo safeguard, not authentication (decisions.md D32).

To put it on a host (Docker or plain Node), see [docs/deploy.md](docs/deploy.md). The live camera needs https or localhost.

To rehearse both demo beats with every outcome asserted, run `cd backend && npm run demo:rehearse`. `-- --runs 3` repeats it; `-- --check-upload` makes one real vision call. `npm run demo:reset` restores the clean demo data in about a second without the API. For a stage with no network, set `PHOTO_UPLOAD=off` in `.env`. The presenter's run sheet is **`docs/demo-script.md`**.

Tests:
- `cd backend && npm test` (204 tests, on a separate `chhanni_test` database; needs the database server up);
- `cd audit-engine && .venv\Scripts\python.exe -m pytest` (158 tests).

GitHub Actions (`.github/workflows/ci.yml`, D37) runs both suites and the dashboard build on every pull request and every push to `main`; `change-ledger.yml` checks the ledger (D25).

Reproducible detection report: `cd audit-engine && .venv\Scripts\python.exe -m chhanni_audit.run_detection` (several minutes; `--quick` for a smoke test, `--no-write` to print only).

## Layout

- `backend/`: Express API, escrow and flag rules enforced in Postgres (`db/migrations/`), engine subprocess runner.
- `audit-engine/`: Python statistical engine (`chhanni_audit`): synthetic generator, tamper injector, checks, JSON service.
- `frontend/`: React web app: home, Scan (live camera), Audit, Credits, Cleanup (decisions.md D41).
- `data/`: `synthetic/` (generated) and `public/` (CPCB reports + the real-data Benford result).
- `docs/`:
  - `decisions.md`: why things are built this way;
  - `SPEC.md`: scope;
  - `tasklist.md`: build status;
  - `data-sources.md`: which figures are verified;
  - `demo-script.md`: the run sheet.

## Subagents

- `stats-auditor`: builds and tests the audit engine.
- `demo-verifier`: read-only; independently checks work against decisions/SPEC/data-sources before anything is marked done.
