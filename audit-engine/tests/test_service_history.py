"""Service protocol for the own-history check and the `pad` demo tamper (SYNTHETIC data)."""

import numpy as np
import pandas as pd
import pytest

from chhanni_audit import service
from chhanni_audit.pipeline import audit
from chhanni_audit.synthetic import HistoryParams, generate_dataset, generate_history


@pytest.fixture(scope="module")
def gen():
    return service.run_command("generate", {"seed": 2026, "history": {"n_windows": 6}})


@pytest.fixture(scope="module")
def window_logs(gen):
    return [dict(r, entry_id=i + 1) for i, r in enumerate(gen["logs"])]


@pytest.fixture(scope="module")
def daily(gen):
    h = pd.DataFrame({k: gen["history"][k] for k in ("ward_code", "entry_date", "tonnage")})
    d = h.groupby(["ward_code", "entry_date"]).agg(tonnage=("tonnage", "sum"), n_entries=("tonnage", "size")).reset_index()
    return d.to_dict("records")


def test_generate_history_matches_generator_and_precedes_window(gen):
    ds = generate_dataset(2026)
    ref = generate_history(ds, HistoryParams(n_windows=6))
    h = gen["history"]
    assert h["n_entries"] == len(ref) == len(h["tonnage"]) == len(h["ward_code"]) == len(h["entry_date"])
    assert np.array_equal(np.asarray(h["tonnage"]), ref["tonnage"].to_numpy())
    assert h["period_end"] < gen["summary"]["period_start"]
    assert "SYNTHETIC" in h["notice"]
    assert "history" not in service.run_command("generate", {"seed": 2026})


def test_generate_rejects_bad_history():
    with pytest.raises(service.InvalidInput):
        service.run_command("generate", {"history": {"n_windows": 13}})
    with pytest.raises(service.InvalidInput):
        service.run_command("generate", {"history": {"windows": 6}})


def test_audit_with_history_daily_equals_direct_pipeline(gen, window_logs, daily):
    out = service.run_command("audit", {"wards": gen["wards"], "logs": window_logs, "history_daily": daily})
    ds = generate_dataset(2026)
    hd = pd.DataFrame(daily)
    hd["entry_date"] = pd.to_datetime(hd["entry_date"])
    direct = audit(ds.wards, ds.logs, period_start=ds.period_start, period_end=ds.period_end, history_daily=hd)
    q = {r["ward_code"]: r["metrics"]["history"]["q_value"] for r in out["db"]["ward_scores"]}
    for r in direct.ward_score_records():
        assert q[r["ward_code"]] == r["metrics"]["history"]["q_value"]
    assert out["db"]["run"]["params"]["n_history_daily_rows_used"] == len(daily)
    assert out["db"]["run"]["summary"]["flagged_wards"] == []


def test_history_daily_on_or_after_window_start_is_ignored(gen, window_logs, daily):
    extra = daily + [{"ward_code": "SYN-W01", "entry_date": gen["summary"]["period_start"], "tonnage": 9999, "n_entries": 1}]
    out = service.run_command("audit", {"wards": gen["wards"], "logs": window_logs, "history_daily": extra})
    assert out["db"]["run"]["params"]["n_history_daily_rows_used"] == len(daily)


def test_history_daily_validation(gen, window_logs, daily):
    for bad in (daily + daily[:1], [dict(daily[0], n_entries=0)], [dict(daily[0], tonnage=-1)], {"x": 1}):
        with pytest.raises(service.InvalidInput):
            service.run_command("audit", {"wards": gen["wards"], "logs": window_logs, "history_daily": bad})


def test_pad_inject_default_size_and_spread_only(window_logs):
    out = service.run_command("inject", {"seed": 2026, "ward_code": "SYN-W27", "kind": "pad", "logs": window_logs})
    assert out["sizing"]["fraction"] == 0.5 and out["sizing"]["fraction_source"] == "default"
    assert out["report"]["overreport_ratio"] == pytest.approx(1.5, abs=0.05)
    assert all(e["is_injected_tamper"] for e in out["entries"])
    with pytest.raises(service.InvalidInput):
        service.run_command("inject", {"seed": 2026, "ward_code": "SYN-W27", "kind": "pad", "placement": "last_day", "logs": window_logs})


def test_demo_pad_is_flagged_by_history_only(gen, window_logs, daily):
    inj = service.run_command("inject", {"seed": 2026, "ward_code": "SYN-W27", "kind": "pad", "logs": window_logs})
    logs = window_logs + [dict(e, entry_id=len(window_logs) + i + 1) for i, e in enumerate(inj["entries"])]
    out = service.run_command("audit", {"wards": gen["wards"], "logs": logs, "history_daily": daily})
    s = out["db"]["run"]["summary"]
    assert s["flagged_wards"] == ["SYN-W27"]
    assert s["flagged_by_check"]["history"] == ["SYN-W27"]
    assert [f["check_type"] for f in out["db"]["flags"]] == ["history"]


def test_pad_default_matches_its_heldout_report():
    import json

    from chhanni_audit.paths import synthetic_dir

    path = synthetic_dir() / "synthetic_history_demo_report.json"
    if not path.exists():
        pytest.skip("run python -m chhanni_audit.run_history_demo_eval")
    rows = json.loads(path.read_text(encoding="utf-8"))["scenarios"]
    pad = next(r for r in rows if r["scenario"]["kind"] == "pad")
    assert pad["scenario"]["fraction"] == service.DEFAULT_INJECT_FRACTIONS[("pad", "spread")]
    c = pad["checks"]
    assert c["history"]["tp_pooled"] / c["history"]["n_tampered_pooled"] >= 0.9
    assert c["benford"]["tp_pooled"] == c["roundness"]["tp_pooled"] == c["baseline_daily"]["tp_pooled"] == 0


def test_empty_history_daily_means_no_history_test(gen, window_logs):
    out = service.run_command("audit", {"wards": gen["wards"], "logs": window_logs, "history_daily": []})
    assert all(not r["metrics"]["history"]["applicable"] for r in out["db"]["ward_scores"])
