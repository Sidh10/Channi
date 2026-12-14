"""Own-history check (T5): multi-seed evaluation and pre-registered go / no-go (SYNTHETIC data only).

    python -m chhanni_audit.run_history_eval              # full run on the held-out seeds
    python -m chhanni_audit.run_history_eval --dev        # development seeds only, NOT for reporting
    python -m chhanni_audit.run_history_eval --no-write   # print only

Writes (unless --no-write or --dev) under <AUDIT_ENGINE_DATA_DIR>/synthetic/:
* synthetic_history_report.json   every number behind the printed report
* synthetic_history_report.txt    the printed report

Same command -> same bytes: fixed seeds, every random stream derived from (seed, purpose),
no timestamps, results independent of --workers.

What is being tested
    Whether the ``history`` check (chhanni_audit/history.py) catches MODERATE whole-ward
    over-reporting, which decisions.md D14 says the cross-ward baseline does not
    (x1.5 caught in <= 27% of runs at the default synthetic setting). The tamper is the
    existing ``inflate`` model, applied to every entry of the target ward in the audit
    window only, i.e. over-reporting that STARTS in the audited window.

Pre-registered go / no-go (written into this file BEFORE the held-out seeds were run;
the thresholds are not tuned afterwards). GO only if all three hold on the held-out seeds:
    G1  calibration: the history check's pooled false-flag rate on clean wards is <= 1%
        in the main setting AND in every sensitivity setting with drift_sigma <= 0.10,
        under both drift models (iid wobble and random-walk wander);
    G2  no extra false alarms overall: the full audit's ('any' check) pooled false-flag
        rate on clean wards in the main setting is <= 1%;
    G3  power: single-ward x1.5 inflation is flagged by the full audit in >= 80% of
        held-out runs in the main setting (pooled rate).
Whatever the verdict, the claim is conditional on the synthetic stability assumption
(main setting: drift_sigma = 0.05, i.e. a ward's genuine monthly tonnage moves ~5% on its
own). No verified figure for real ward stability exists in docs/data-sources.md, so the
drift sweep is reported next to the headline and must be quoted with it.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from dataclasses import asdict, replace
from typing import Any, Sequence

import numpy as np

from . import __version__
from .evaluate import CLEAN, Scenario, aggregate, apply_scenario, choose_targets, score_run
from .paths import synthetic_output_path
from .pipeline import SYNTHETIC_NOTICE, AuditConfig, audit
from .synthetic import HistoryParams, generate_dataset, with_history
from .tamper import TamperSpec, inject

HELDOUT_SEEDS = tuple(range(6000, 6100))
DEV_SEEDS = tuple(range(9200, 9220))  # looked at during development; never reported

MAIN = HistoryParams()
SINGLE_FACTORS = (1.1, 1.2, 1.3, 1.5, 2.0)
MULTI_FACTORS = (1.3, 1.5)
SENS_SIGMAS = (0.02, 0.05, 0.10, 0.20)
SENS_MODELS = ("iid", "random_walk")
SENS_FACTORS = (1.3, 1.5)
WINDOW_COUNTS = (4, 12)

G1_MAX_FPR = 0.01
G1_MAX_SIGMA = 0.10
G2_MAX_FPR_ANY = 0.01
G3_FACTOR = 1.5
G3_MIN_TPR = 0.80


def inflate(factor: float, n_targets: int = 1) -> Scenario:
    return Scenario(kind="inflate", mode="replace", fraction=1.0, inflate_factor=factor, n_targets=n_targets)


def main_scenarios() -> tuple[Scenario, ...]:
    return (CLEAN,) + tuple(inflate(f) for f in SINGLE_FACTORS) + tuple(inflate(f, 4) for f in MULTI_FACTORS)


def sens_scenarios() -> tuple[Scenario, ...]:
    return (CLEAN,) + tuple(inflate(f) for f in SENS_FACTORS)


PERSISTENT = inflate(1.5)  # same tamper, but in the history windows too


def settings() -> list[tuple[str, HistoryParams, tuple[Scenario, ...], bool]]:
    """(tag, history params, scenarios, persistent) for every evaluated setting."""
    out = [("main", MAIN, main_scenarios(), False), ("persistent", MAIN, (PERSISTENT,), True)]
    for model in SENS_MODELS:
        for sigma in SENS_SIGMAS:
            if model == MAIN.drift_model and sigma == MAIN.drift_sigma:
                continue  # identical to main; reported from main
            out.append((f"s|{model}|{sigma}", replace(MAIN, drift_model=model, drift_sigma=sigma), sens_scenarios(), False))
    for n in WINDOW_COUNTS:
        out.append((f"w|{n}", replace(MAIN, n_windows=n), (CLEAN, inflate(1.5)), False))
    return out


Task = tuple  # (tag, seed, HistoryParams, scenarios, persistent)


def run_seed(task: Task) -> list[dict[str, Any]]:
    tag, seed, hp, scenarios, persistent = task
    ds = generate_dataset(seed)
    codes = ds.wards["ward_code"].tolist()
    entries = ds.logs.groupby("ward_code", observed=True).size()
    config = AuditConfig(history_windows=max(hp.n_windows, AuditConfig().history_windows))
    out = []
    for sc in scenarios:
        targets = choose_targets(seed, codes, sc.n_targets if sc.kind is not None else 0)
        if persistent:
            full = with_history(ds, ds.logs, hp)
            rng = np.random.default_rng([seed, 23])
            reports = []
            for t in targets:
                full, rep = inject(full, TamperSpec(kind="inflate", ward_code=t, fraction=1.0, inflate_factor=sc.inflate_factor), rng)
                reports.append(rep)
        else:
            window, reports = apply_scenario(ds, sc, targets)
            full = with_history(ds, window, hp)
        res = audit(ds.wards, full, config, period_start=ds.period_start, period_end=ds.period_end, localise=False)
        o = score_run(res.ward_table, full)
        if sorted(o["tampered_wards"]) != sorted(targets):
            raise AssertionError("ground truth does not match injected targets")
        o.update(
            tag=tag,
            seed=seed,
            scenario=sc.key,
            targets=targets,
            n_tampered_entries=[r.n_tampered for r in reports],
            overreport_ratio=[r.overreport_ratio for r in reports],
            target_entries_before=[int(entries[t]) for t in targets],
            n_history_applicable=int(np.isfinite(res.ward_table["p_history"].to_numpy(dtype=float)).sum()),
        )
        out.append(o)
    return out


def run_all(seeds: Sequence[int], workers: int) -> list[dict[str, Any]]:
    tasks = [(tag, s, hp, scs, pers) for tag, hp, scs, pers in settings() for s in seeds]
    if workers <= 1:
        chunks = [run_seed(t) for t in tasks]
    else:
        try:
            with ProcessPoolExecutor(max_workers=workers) as ex:
                chunks = list(ex.map(run_seed, tasks, chunksize=1))
        except BrokenProcessPool:
            print("warning: worker pool broke; re-running serially", file=sys.stderr)
            chunks = [run_seed(t) for t in tasks]
    return [o for c in chunks for o in c]


def _pooled(agg: dict[str, Any], check: str, kind: str) -> float | None:
    c = agg["checks"][check]
    if kind == "tpr":
        return c["tp_pooled"] / c["n_tampered_pooled"] if c["n_tampered_pooled"] else None
    return c["fp_pooled"] / c["n_clean_pooled"] if c["n_clean_pooled"] else None


def summarise(outcomes: list[dict[str, Any]], seeds: Sequence[int]) -> dict[str, Any]:
    res: dict[str, Any] = {"settings": {}}
    for tag, hp, scs, pers in settings():
        res["settings"][tag] = {"history_params": hp.to_dict(), "persistent_tamper": pers, "scenarios": [aggregate(outcomes, sc, tag) for sc in scs]}

    def find(tag: str, sc: Scenario) -> dict[str, Any]:
        if tag.startswith("s|") and tag == f"s|{MAIN.drift_model}|{MAIN.drift_sigma}":
            tag = "main"
        return next(a for a in res["settings"][tag]["scenarios"] if a["scenario"] == asdict(sc))

    g1_rows = [("main", _pooled(find("main", CLEAN), "history", "fpr"))]
    for model in SENS_MODELS:
        for sigma in SENS_SIGMAS:
            if sigma <= G1_MAX_SIGMA:
                g1_rows.append((f"s|{model}|{sigma}", _pooled(find(f"s|{model}|{sigma}", CLEAN), "history", "fpr")))
    g1 = all(v is not None and v <= G1_MAX_FPR for _, v in g1_rows)
    g2_val = _pooled(find("main", CLEAN), "any", "fpr")
    g2 = g2_val is not None and g2_val <= G2_MAX_FPR_ANY
    g3_agg = find("main", inflate(G3_FACTOR))
    g3_val = _pooled(g3_agg, "any", "tpr")
    g3 = g3_val is not None and g3_val >= G3_MIN_TPR
    res["go_no_go"] = {
        "verdict": "GO" if (g1 and g2 and g3) else "NO-GO",
        "seeds": [min(seeds), max(seeds), len(seeds)],
        "G1_history_fpr_clean": {"pass": g1, "threshold": G1_MAX_FPR, "values": dict(g1_rows)},
        "G2_any_check_fpr_clean_main": {"pass": g2, "threshold": G2_MAX_FPR_ANY, "value": g2_val},
        "G3_single_x1.5_tpr_any_main": {
            "pass": g3,
            "threshold": G3_MIN_TPR,
            "value": g3_val,
            "wilson95": g3_agg["checks"]["any"].get("tpr_pooled_wilson95"),
        },
        "conditional_on": "synthetic ward stability: iid drift_sigma = 0.05 per 28-day window; see the drift sweep",
    }
    return res


def _p(x: float | None) -> str:
    return "  n/a " if x is None else f"{100 * x:5.1f}%"


def render(summary: dict[str, Any]) -> str:
    L = ["=" * 100, "OWN-HISTORY CHECK: HELD-OUT EVALUATION (T5)  --  ALL DATA SYNTHETIC (decisions.md D5)", "=" * 100]
    g = summary["go_no_go"]
    L.append(f"seeds {g['seeds'][0]}-{g['seeds'][1]} ({g['seeds'][2]} runs per row); engine {__version__}")
    L.append("Rates are pooled over runs: TPR = tampered wards flagged / tampered wards; FPR = clean wards flagged / clean wards.")
    L.append("Columns: history = the new check alone; baseline = cross-ward baseline alone; any = the full audit (all 5 checks, one BH).")
    L.append("")
    for tag, block in summary["settings"].items():
        hp = block["history_params"]
        L.append(
            f"[{tag}] drift={hp['drift_model']} sigma={hp['drift_sigma']} city_sigma={hp['city_sigma']} "
            f"windows={hp['n_windows']}{'  (tamper also in history)' if block['persistent_tamper'] else ''}"
        )
        L.append(f"  {'scenario':<26}{'TPR hist':>10}{'TPR base':>10}{'TPR any':>10}{'FPR hist':>10}{'FPR any':>10}")
        for a in block["scenarios"]:
            sc = a["scenario"]
            name = "clean" if sc["kind"] is None else f"inflate x{sc['inflate_factor']} ({sc['n_targets']} ward{'s' if sc['n_targets'] > 1 else ''})"
            L.append(
                f"  {name:<26}{_p(_pooled(a, 'history', 'tpr')):>10}{_p(_pooled(a, 'baseline', 'tpr')):>10}"
                f"{_p(_pooled(a, 'any', 'tpr')):>10}{_p(_pooled(a, 'history', 'fpr')):>10}{_p(_pooled(a, 'any', 'fpr')):>10}"
            )
        L.append("")
    L.append("PRE-REGISTERED GO / NO-GO")
    L.append(f"  G1 history FPR on clean wards <= {100 * G1_MAX_FPR:.0f}% (main + sigma <= {G1_MAX_SIGMA}, both drift models): {'PASS' if g['G1_history_fpr_clean']['pass'] else 'FAIL'}")
    for k, v in g["G1_history_fpr_clean"]["values"].items():
        L.append(f"      {k:<22}{_p(v)}")
    L.append(f"  G2 full-audit FPR on clean wards (main) <= {100 * G2_MAX_FPR_ANY:.0f}%: {_p(g['G2_any_check_fpr_clean_main']['value'])}  {'PASS' if g['G2_any_check_fpr_clean_main']['pass'] else 'FAIL'}")
    w = g["G3_single_x1.5_tpr_any_main"]
    L.append(f"  G3 single-ward x1.5 caught (main) >= {100 * G3_MIN_TPR:.0f}%: {_p(w['value'])} (Wilson 95% {w['wilson95']})  {'PASS' if w['pass'] else 'FAIL'}")
    L.append(f"  VERDICT: {g['verdict']}   (conditional on {g['conditional_on']})")
    L.append("")
    L.append("LIMITS: the check sees change only (over-reporting present in the whole history is invisible to it,")
    L.append("see [persistent]); a genuine local jump looks like inflation; ward stability is a synthetic choice.")
    L.append(SYNTHETIC_NOTICE)
    return "\n".join(L) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dev", action="store_true", help="development seeds; nothing is written")
    ap.add_argument("--no-write", action="store_true")
    ap.add_argument("--workers", type=int, default=min(4, os.cpu_count() or 1))
    args = ap.parse_args(argv)
    seeds = DEV_SEEDS if args.dev else HELDOUT_SEEDS
    outcomes = run_all(seeds, args.workers)
    summary = summarise(outcomes, seeds)
    text = render(summary)
    print(text, end="")
    if not (args.dev or args.no_write):
        report = {"data_notice": SYNTHETIC_NOTICE, "engine_version": __version__, "seeds": list(seeds), **summary}
        synthetic_output_path("synthetic_history_report.json").write_text(
            json.dumps(report, indent=1, allow_nan=False, sort_keys=False) + "\n", encoding="utf-8"
        )
        synthetic_output_path("synthetic_history_report.txt").write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
