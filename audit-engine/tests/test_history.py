"""Own-history check (T4) and the synthetic history generator. All data SYNTHETIC."""

from dataclasses import replace

import numpy as np
import pandas as pd
import pytest

from chhanni_audit.history import own_history_check, window_means
from chhanni_audit.pipeline import AuditConfig, audit
from chhanni_audit.scoring import CHECKS
from chhanni_audit.synthetic import HistoryParams, generate_dataset, generate_history, with_history
from chhanni_audit.tamper import TamperSpec, inject

H_COL = CHECKS.index("history")


# ---------------------------------------------------------------- generator


def test_history_generator_is_deterministic_and_precedes_the_window(demo_dataset):
    hp = HistoryParams()
    a = generate_history(demo_dataset, hp)
    b = generate_history(demo_dataset, hp)
    pd.testing.assert_frame_equal(a, b)
    n_days = demo_dataset.params.n_days
    assert a["entry_date"].max() == demo_dataset.period_start - pd.Timedelta(days=1)
    assert a["entry_date"].min() == demo_dataset.period_start - pd.Timedelta(days=n_days * hp.n_windows)
    assert set(a["data_origin"]) == {"synthetic"}
    assert not a["is_injected_tamper"].any()
    assert set(a["ward_code"].astype(str)) == set(demo_dataset.wards["ward_code"])


def test_history_does_not_change_the_current_window(demo_dataset):
    before = demo_dataset.logs.copy()
    full = with_history(demo_dataset, demo_dataset.logs, HistoryParams())
    cur = full[full["entry_date"] >= demo_dataset.period_start]
    assert np.array_equal(cur["tonnage"].to_numpy(), before["tonnage"].to_numpy())
    assert full["entry_id"].is_unique
    pd.testing.assert_frame_equal(demo_dataset.logs, before)


def test_history_params_validate():
    with pytest.raises(ValueError):
        HistoryParams(n_windows=0)
    with pytest.raises(ValueError):
        HistoryParams(drift_model="trend")
    with pytest.raises(ValueError):
        HistoryParams(drift_sigma=-0.1)


# ---------------------------------------------------------------- check maths


def test_window_means_bins_complete_windows_only():
    # 3 complete 2-day windows before day 0 plus a partial one (only day -7 of [-8,-7])
    days = np.array([-7, -6, -5, -4, -3, -2, -1, 0, 1], dtype=np.int64)
    kg = np.full(days.size, 1000.0)
    widx = np.zeros(days.size, dtype=np.int64)
    m, n = window_means(kg, widx, days, n_wards=1, n_days=2, max_windows=6)
    assert m.shape == (1, 3)  # the partial window [-8,-7] is dropped
    assert np.allclose(m, 1.0)  # 2 t over 2 days = 1 t/day
    assert np.array_equal(n, np.full((1, 3), 2))


def test_check_is_not_applicable_without_enough_history():
    cur = np.ones(10)
    hist = np.ones((10, 3))  # forecast uses 3 windows, needs at least one more for the scale
    out = own_history_check(cur, hist, np.full((10, 3), 50), forecast_windows=3)
    assert np.all(np.isnan(out["p_value"]))


def _stable_wards(n_wards=40, n_hist=6, sigma=0.05, seed=0):
    rng = np.random.default_rng(seed)
    level = rng.normal(3.0, 0.5, n_wards)
    hist = np.exp(level[:, None] + rng.normal(0, sigma, (n_wards, n_hist)))
    cur = np.exp(level + rng.normal(0, sigma, n_wards))
    entries = np.full((n_wards, n_hist), 1000)
    return cur, hist, entries


def test_check_flags_a_ward_that_jumps_against_its_own_history():
    cur, hist, entries = _stable_wards()
    cur[7] *= 1.5
    out = own_history_check(cur, hist, entries)
    assert np.nanargmin(out["p_value"]) == 7
    assert out["p_value"][7] < 1e-4
    assert out["ratio_to_forecast"][7] == pytest.approx(1.5, rel=0.15)


def test_city_wide_shift_is_not_a_ward_anomaly():
    cur, hist, entries = _stable_wards(seed=1)
    out_base = own_history_check(cur, hist, entries)
    out_shift = own_history_check(cur * 1.3, hist, entries)  # every ward up 30% (e.g. season)
    assert np.allclose(out_base["p_value"], out_shift["p_value"])


def test_check_is_one_sided():
    cur, hist, entries = _stable_wards(seed=2)
    cur[3] /= 1.5  # under-reporting is not flagged (same a-priori direction as the baseline)
    out = own_history_check(cur, hist, entries)
    assert out["p_value"][3] > 0.5


def test_ward_missing_a_history_window_is_not_scored():
    cur, hist, entries = _stable_wards(seed=3)
    hist[5, 2] = np.nan
    out = own_history_check(cur, hist, entries)
    assert np.isnan(out["p_value"][5])
    assert np.isfinite(out["p_value"][4])


# ---------------------------------------------------------------- pipeline


def test_without_history_rows_the_check_is_absent_and_nothing_else_changes(demo_dataset):
    res = audit(demo_dataset.wards, demo_dataset.logs, localise=False)
    assert np.all(np.isnan(res.p[:, H_COL]))
    off = audit(demo_dataset.wards, demo_dataset.logs, AuditConfig(history_windows=0), localise=False)
    assert np.array_equal(np.isnan(res.q), np.isnan(off.q))
    assert np.allclose(res.q[np.isfinite(res.q)], off.q[np.isfinite(off.q)], rtol=0, atol=0)
    assert res.n_tests == off.n_tests


def test_history_rows_do_not_leak_into_the_window_checks(demo_dataset):
    full = with_history(demo_dataset, demo_dataset.logs, HistoryParams())
    a = audit(demo_dataset.wards, demo_dataset.logs, localise=False)
    b = audit(
        demo_dataset.wards, full, period_start=demo_dataset.period_start, period_end=demo_dataset.period_end, localise=False
    )
    other = [j for j, c in enumerate(CHECKS) if c != "history"]
    assert np.allclose(a.p[:, other], b.p[:, other], equal_nan=True, rtol=0, atol=0)
    assert np.all(np.isfinite(b.p[:, H_COL]))
    assert b.n_tests == a.n_tests + len(demo_dataset.wards)


def test_moderate_inflation_flagged_by_history_in_the_joint_bh(demo_dataset):
    spec = TamperSpec(kind="inflate", ward_code="SYN-W27", fraction=1.0, inflate_factor=1.5)
    tampered, _ = inject(demo_dataset.logs, spec, np.random.default_rng(1))
    full = with_history(demo_dataset, tampered, HistoryParams())
    res = audit(
        demo_dataset.wards, full, period_start=demo_dataset.period_start, period_end=demo_dataset.period_end, localise=False
    )
    tbl = res.ward_table.set_index("ward_code")
    assert tbl.loc["SYN-W27", "flag_history"]
    assert tbl["flag_history"].sum() == 1
    rec = next(r for r in res.ward_score_records() if r["ward_code"] == "SYN-W27")
    h = rec["metrics"]["history"]
    assert h["applicable"] and h["flagged"]
    assert h["windows_used"] == 6
    assert h["ratio_to_forecast"] == pytest.approx(1.5, rel=0.1)
    flags = [f for f in res.flag_records() if f["check_type"] == "history"]
    assert len(flags) == 1 and flags[0]["details"]["level"] == "ward"


@pytest.mark.parametrize("drift_model", ["iid", "random_walk"])
def test_clean_history_gives_no_false_flags_on_dev_seeds(drift_model):
    # development seeds only (9200-9204); never used in a reported table
    hp = HistoryParams(drift_model=drift_model)
    flags = 0
    for seed in range(9200, 9205):
        ds = generate_dataset(seed)
        full = with_history(ds, ds.logs, hp)
        res = audit(ds.wards, full, period_start=ds.period_start, period_end=ds.period_end, localise=False)
        flags += int(res.ward_table["flag_history"].sum())
    assert flags == 0


def test_history_eval_runs_and_scores_one_dev_seed():
    from chhanni_audit import run_history_eval as rh

    tag, hp, scs, pers = rh.settings()[0]
    out = rh.run_seed((tag, 9200, hp, scs, pers))
    assert [o["scenario"] for o in out] == [s.key for s in scs]
    assert all(o["n_history_applicable"] == 40 for o in out)
    persistent = next(s for s in rh.settings() if s[3])
    (o,) = rh.run_seed((persistent[0], 9200, persistent[1], persistent[2], True))
    assert o["tp_history"] == 0  # inflation present all along is invisible to the history check


# ---------------------------------------------------------------- daily totals + pad tamper


def _daily_totals(logs, before):
    h = logs[logs["entry_date"] < before].copy()
    h["ward_code"] = h["ward_code"].astype(str)
    g = h.groupby(["ward_code", "entry_date"], observed=True)["tonnage"].agg(["sum", "size"]).reset_index()
    return g.rename(columns={"sum": "tonnage", "size": "n_entries"})


def test_daily_totals_give_the_same_history_result_as_trip_rows(demo_dataset):
    full = with_history(demo_dataset, demo_dataset.logs, HistoryParams())
    rows = audit(demo_dataset.wards, full, period_start=demo_dataset.period_start, period_end=demo_dataset.period_end, localise=False)
    daily = _daily_totals(full, demo_dataset.period_start)
    agg = audit(
        demo_dataset.wards,
        demo_dataset.logs,
        period_start=demo_dataset.period_start,
        period_end=demo_dataset.period_end,
        localise=False,
        history_daily=daily,
    )
    assert np.allclose(rows.p, agg.p, equal_nan=True, rtol=1e-9, atol=0)


def test_history_daily_rejects_duplicate_ward_days(demo_dataset):
    daily = _daily_totals(with_history(demo_dataset, demo_dataset.logs, HistoryParams()), demo_dataset.period_start)
    bad = pd.concat([daily, daily.iloc[:1]], ignore_index=True)
    with pytest.raises(ValueError, match="more than one row"):
        audit(demo_dataset.wards, demo_dataset.logs, localise=False, history_daily=bad)


def test_pad_is_add_only_and_adds_about_the_fraction(demo_dataset):
    with pytest.raises(ValueError):
        TamperSpec(kind="pad", ward_code="SYN-W27", mode="replace", fraction=0.5)
    spec = TamperSpec(kind="pad", ward_code="SYN-W27", mode="add", fraction=0.5)
    out, rep = inject(demo_dataset.logs, spec, np.random.default_rng(5))
    assert rep.overreport_ratio == pytest.approx(1.5, abs=0.1)
    added = out[out["is_injected_tamper"]]
    assert len(added) == rep.n_tampered and (added["tonnage"] > 0).all()
    assert set(added["entry_date"]) <= set(demo_dataset.logs["entry_date"])


def test_pad_is_caught_by_history_not_by_the_digit_tests(demo_dataset):
    spec = TamperSpec(kind="pad", ward_code="SYN-W27", mode="add", fraction=0.5)
    window, _ = inject(demo_dataset.logs, spec, np.random.default_rng(5))
    full = with_history(demo_dataset, window, HistoryParams())
    res = audit(demo_dataset.wards, full, period_start=demo_dataset.period_start, period_end=demo_dataset.period_end, localise=False)
    row = res.ward_table.set_index("ward_code").loc["SYN-W27"]
    assert row["flag_history"]
    assert not row["flag_benford"] and not row["flag_roundness"] and not row["flag_baseline_daily"]
