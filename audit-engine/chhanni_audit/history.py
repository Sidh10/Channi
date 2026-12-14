"""Own-history check (``history``): does a ward report much more than its own past predicts?

Question it answers
    The cross-ward ``baseline`` asks "is this ward high for a ward like it?", so its
    power is bounded by unexplained ward-to-ward variation (decisions.md D14: moderate
    inflation is not reliably caught). This check instead compares a ward with ITSELF:
    the audit window's mean daily tonnage against a forecast from the ward's own
    preceding windows of the same length. A ward that starts over-reporting jumps
    against its own record even when it still looks ordinary next to other wards.

Method (fixed before any evaluation; never tuned on reported seeds)
    * Y[w, h] = log(mean daily reported tonnage) of ward w in window h. h = 0 is the
      audit window; h = 1, 2, ... are the complete windows before it, most recent first.
    * City adjustment: each window gets a city-wide shift c[h] = median over wards of
      (Y[w, h] - the ward's mean over its history windows). A season or a city-wide
      change moves every ward together and is removed; one ward moving alone is not.
      The median is robust while fewer than half the wards move together.
    * Forecast for the audit window = mean of the K most recent city-adjusted history
      windows (K = ``forecast_windows``, default 3). Error e0 = adjusted Y[w, 0] - forecast.
    * Scale: the SAME forecast is replayed on the ward's own past (each older window
      predicted from the K windows before it). Those back-test errors measure how far a
      ward's own month-to-month record normally moves, including slow drift, so the
      check is calibrated whether wards wobble around a level or wander. Their variance
      is pooled across wards with var = a + b / entries-per-window (wards with fewer
      trips are noisier), fitted by least squares on squared errors (unbiased, and an
      outlier only makes the check more conservative).
    * z = e0 / scale; one-sided upper p-value from Student t (df = back-test errors - 2),
      for the same a-priori reason as ``baseline``: the audit exists to stop over-issued
      credits. Under-reporting is shown as a z-score but never flagged.

Honest limits
    * It only sees CHANGE. A ward that over-reported through its whole history looks
      normal to it; the cross-ward ``baseline`` is the check for that.
    * Its sensitivity is set by how stable a ward's genuine tonnage is from one window
      to the next. On synthetic data that stability is a generator choice
      (``synthetic.HistoryParams``), not a measured fact about Delhi wards; no verified
      figure for it exists in docs/data-sources.md.
    * A genuine local jump (a new market, a reassigned beat, a festival in one ward)
      looks the same as inflation. A flag holds credits for inspection; it is not proof.
    * Needs at least K + 1 complete history windows per ward; otherwise not applicable.
"""

from __future__ import annotations

import numpy as np
from scipy import stats

DEFAULT_HISTORY_WINDOWS = 6
DEFAULT_FORECAST_WINDOWS = 3


def window_means(
    kg: np.ndarray,
    ward_idx: np.ndarray,
    day_offset: np.ndarray,
    n_wards: int,
    n_days: int,
    max_windows: int,
    counts: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """Mean daily tonnage (t) per ward in each COMPLETE window before the audit window.

    `day_offset` is each entry's day relative to the audit window's first day (history
    entries are negative). Window h (1-based) covers offsets [-h*n_days, -(h-1)*n_days - 1].
    A window counts only if the log reaches back to its first day; a ward with no entries
    in a counted window gets NaN there. Returns (means, entry_counts), column 0 = most recent.

    Each record is one log entry by default. With `counts`, a record is a pre-summed group
    (e.g. one ward-day total of `counts` entries), so the backend can send daily totals
    instead of every trip row; the result is the same."""
    day_offset = np.asarray(day_offset, dtype=np.int64)
    hist = day_offset < 0
    if max_windows <= 0 or not hist.any() or n_days <= 0:
        return np.full((n_wards, 0), np.nan), np.zeros((n_wards, 0), dtype=np.int64)
    earliest = int(day_offset[hist].min())
    n_win = min(int(max_windows), (-earliest) // n_days)
    if n_win <= 0:
        return np.full((n_wards, 0), np.nan), np.zeros((n_wards, 0), dtype=np.int64)
    sel = hist & (day_offset >= -n_win * n_days)
    h = (-day_offset[sel] - 1) // n_days  # 0 = most recent history window
    flat = np.asarray(ward_idx)[sel] * n_win + h
    totals = np.bincount(flat, weights=np.asarray(kg, dtype=float)[sel], minlength=n_wards * n_win).reshape(n_wards, n_win)
    w = None if counts is None else np.asarray(counts, dtype=float)[sel]
    n = np.rint(np.bincount(flat, weights=w, minlength=n_wards * n_win)).astype(np.int64).reshape(n_wards, n_win)
    means = np.where(n > 0, totals / 1000.0 / n_days, np.nan)
    return means, n


def _empty(n: int) -> dict[str, np.ndarray]:
    keys = ("p_value", "z", "ratio_to_forecast", "forecast_mean_t", "scale")
    out = {k: np.full(n, np.nan) for k in keys}
    out["windows_used"] = np.zeros(n, dtype=np.int64)
    out["df"] = 0
    out["city_shift"] = float("nan")
    return out


def own_history_check(
    current_mean_t: np.ndarray,
    history_mean_t: np.ndarray,
    history_entries: np.ndarray,
    forecast_windows: int = DEFAULT_FORECAST_WINDOWS,
) -> dict[str, np.ndarray]:
    """One-sided own-history check per ward (see module docstring)."""
    cur = np.asarray(current_mean_t, dtype=float)
    hist = np.asarray(history_mean_t, dtype=float)
    n_w = cur.size
    out = _empty(n_w)
    K = int(forecast_windows)
    if hist.ndim != 2 or hist.shape[0] != n_w or K < 1:
        raise ValueError("history_mean_t must be (n_wards, n_windows) and forecast_windows >= 1")
    H = hist.shape[1]
    if H < K + 1:
        return out
    ok = np.isfinite(cur) & (cur > 0) & np.all(np.isfinite(hist) & (hist > 0), axis=1)
    if ok.sum() < 5:
        return out

    Y0 = np.log(cur[ok])
    Yh = np.log(hist[ok])
    mu = Yh.mean(axis=1)
    c_hist = np.median(Yh - mu[:, None], axis=0)
    c0 = float(np.median(Y0 - mu))
    A0 = Y0 - c0
    Ah = Yh - c_hist[None, :]

    forecast = Ah[:, :K].mean(axis=1)
    e0 = A0 - forecast
    back = np.stack([Ah[:, h] - Ah[:, h + 1 : h + 1 + K].mean(axis=1) for h in range(H - K)], axis=1)

    n_per_window = np.asarray(history_entries, dtype=float)[ok].mean(axis=1)
    inv_n = np.repeat(1.0 / np.maximum(n_per_window, 1.0), back.shape[1])
    sq = (back**2).ravel()
    pooled = float(sq.mean())
    X = np.column_stack([np.ones_like(inv_n), inv_n])
    (a, b), *_ = np.linalg.lstsq(X, sq, rcond=None)
    var = a + b / np.maximum(n_per_window, 1.0)
    var = np.maximum(var, (0.25**2) * pooled)
    scale = np.sqrt(var)
    df = max(1, sq.size - 2)
    z = e0 / scale

    out["p_value"][ok] = stats.t.sf(z, df)
    out["z"][ok] = z
    out["ratio_to_forecast"][ok] = np.exp(e0)
    out["forecast_mean_t"][ok] = np.exp(forecast + c0)
    out["scale"][ok] = scale
    out["windows_used"][ok] = H
    out["df"] = df
    out["city_shift"] = float(np.exp(c0 - c_hist[:K].mean()))
    return out
