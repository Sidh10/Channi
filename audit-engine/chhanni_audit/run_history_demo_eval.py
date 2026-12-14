"""Held-out check of the live-demo injections with the own-history check on (SYNTHETIC data only).

    python -m chhanni_audit.run_history_demo_eval            # writes synthetic_history_demo_report.{json,txt}
    python -m chhanni_audit.run_history_demo_eval --no-write

Why: decisions.md D28 evaluated whole-ward inflation (existing rows x factor). The live demo log
is append-only (D18), so the demo shows over-reporting with ``pad`` instead: phantom trips copied
(with jitter) from the ward's own loads, adding ~50% to its total. This script measures, on the
same held-out seeds as D28 (6000-6099) and the same main history setting, (a) how often ``pad`` at
the demo size is caught and by which check, and (b) how the existing beat-2 demo injections behave
now that the history check is on (does it co-fire?). Nothing here sets a threshold; sizes are the
service defaults. Same command -> same bytes.
"""

from __future__ import annotations

import argparse
import json
import os
from typing import Any

from . import __version__
from .evaluate import CLEAN, Scenario, aggregate
from .paths import synthetic_output_path
from .pipeline import SYNTHETIC_NOTICE
from .run_history_eval import HELDOUT_SEEDS, MAIN, _p, _pooled
from .run_history_eval import run_seed as history_run_seed
from .scoring import CHECKS
from .service import DEFAULT_INJECT_FRACTIONS


def demo_scenarios() -> tuple[Scenario, ...]:
    return (CLEAN,) + tuple(
        Scenario(kind=k, mode="add", fraction=f, placement=p, n_targets=1) for (k, p), f in DEFAULT_INJECT_FRACTIONS.items()
    )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--no-write", action="store_true")
    ap.add_argument("--workers", type=int, default=min(4, os.cpu_count() or 1))
    args = ap.parse_args(argv)
    tasks = [("demo", s, MAIN, demo_scenarios(), False) for s in HELDOUT_SEEDS]
    if args.workers > 1:
        from concurrent.futures import ProcessPoolExecutor

        with ProcessPoolExecutor(max_workers=args.workers) as ex:
            chunks = list(ex.map(history_run_seed, tasks, chunksize=1))
    else:
        chunks = [history_run_seed(t) for t in tasks]
    outcomes = [o for c in chunks for o in c]
    rows = [aggregate(outcomes, sc, "demo") for sc in demo_scenarios()]

    L = [
        "=" * 104,
        "LIVE-DEMO INJECTIONS WITH THE OWN-HISTORY CHECK ON  --  ALL DATA SYNTHETIC (decisions.md D5)",
        "=" * 104,
        f"held-out seeds {HELDOUT_SEEDS[0]}-{HELDOUT_SEEDS[-1]} ({len(HELDOUT_SEEDS)} runs per row), one target ward, "
        f"history: {MAIN.n_windows} windows, drift {MAIN.drift_model} sigma={MAIN.drift_sigma}; engine {__version__}",
        "Pooled rate of the target ward flagged by each check (one joint BH); last column = clean wards falsely flagged (full audit).",
        "",
        f"  {'injection (add mode, service default size)':<44}" + "".join(f"{c:>15}" for c in CHECKS) + f"{'any':>8}{'FPR any':>9}",
    ]
    for a in rows:
        sc = a["scenario"]
        name = "clean" if sc["kind"] is None else f"{sc['kind']}/{sc['placement']} {sc['fraction']} (x{a['overreport_ratio']['mean']:.2f} t)"
        if sc["kind"] is None:
            cells = "".join(f"{'n/a':>15}" for _ in CHECKS) + f"{'n/a':>8}"
        else:
            cells = "".join(f"{_p(_pooled(a, c, 'tpr')):>15}" for c in CHECKS) + f"{_p(_pooled(a, 'any', 'tpr')):>8}"
        L.append(f"  {name:<44}{cells}{_p(_pooled(a, 'any', 'fpr')):>9}")
    L += ["", SYNTHETIC_NOTICE]
    text = "\n".join(L) + "\n"
    print(text, end="")
    if not args.no_write:
        report = {
            "data_notice": SYNTHETIC_NOTICE,
            "engine_version": __version__,
            "seeds": list(HELDOUT_SEEDS),
            "history_params": MAIN.to_dict(),
            "scenarios": rows,
        }
        synthetic_output_path("synthetic_history_demo_report.json").write_text(
            json.dumps(report, indent=1, allow_nan=False) + "\n", encoding="utf-8"
        )
        synthetic_output_path("synthetic_history_demo_report.txt").write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
