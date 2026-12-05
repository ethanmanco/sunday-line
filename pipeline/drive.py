"""How hard a road works a car, measured the way a lap simulator would.

A virtual driver follows the road never exceeding the speed limit, slows for
each curve so cornering stays under a set grip level, and brakes and
accelerates at moderate rates. From that speed trace we read the same things a
driver feels on a race track: sustained cornering load, braking zones, quick
left-right changes, and the speed you can legally carry.

These speeds are a scoring tool only. The app never shows them as advice.
"""
from __future__ import annotations

import numpy as np

from . import geometry as g

MPH = 0.44704  # m/s


def analyze(xy: np.ndarray, limit_ms_at, cand_cfg: dict, bands: list, drive_cfg: dict) -> dict:
    """xy: projected meters. limit_ms_at(distances) -> speed limit (m/s) at those distances."""
    d, lens, w, r, turn = g.curvature_profile(xy, cand_cfg, bands)
    step = float(lens.mean()) if len(lens) else cand_cfg["resample_step_m"]
    limits = limit_ms_at(d)
    v, lat = g.speed_trace(
        r, step, limits,
        a_lat=drive_cfg["max_lateral_g"] * g.G,
        a_acc=drive_cfg["accel_g"] * g.G,
        a_brake=drive_cfg["brake_g"] * g.G,
    )
    m = g.trace_metrics(v, lat, r, step, turn, drive_cfg)
    m["bins"] = g.trace_bins(v, lat, step, turn, drive_cfg)
    m["weighted_curve_m"] = float((lens * w).sum())
    m["length_m"] = float(lens.sum())
    return m


def shape_drive(xy: np.ndarray, cand_cfg: dict, bands: list, drive_cfg: dict) -> dict:
    """The drive the curves alone allow, capped at shape_cap_mph like the reference tracks."""
    cap = drive_cfg["shape_cap_mph"] * MPH
    return analyze(xy, lambda d: np.full(len(d), cap), cand_cfg, bands, drive_cfg)


def analyze_both(xy: np.ndarray, limit_ms_at, cand_cfg: dict, bands: list, drive_cfg: dict,
                 shape: dict | None = None) -> tuple[dict, dict]:
    """The legal drive (never over the limit) and the shape drive (the curves
    alone), plan 14.5 and 14.6. The legal drive's bins carry both: d and t from
    the legal drive; rt (time), lat, brake and tr from the shape drive. Pass
    `shape` when it's already been run."""
    legal = analyze(xy, limit_ms_at, cand_cfg, bands, drive_cfg)
    shape = shape or shape_drive(xy, cand_cfg, bands, drive_cfg)
    lb, sb = legal.get("bins"), shape.get("bins")
    if lb and sb:
        legal["bins"] = {"d": lb["d"], "t": lb["t"], "rt": sb["t"], "lat": sb["lat"], "brake": sb["brake"], "tr": sb["tr"]}
    return legal, shape


def scores(legal: dict, shape: dict, cfg: dict) -> dict:
    """Twisty and Speed, 0 to 100 (plan 14.5, 14.6, decided 2026-12-05).

    Twisty comes from the shape drive, so it describes the curves and a low
    limit doesn't lower it. It's measured against reference race tracks driven
    the same way (see references.toml): matching their average earns about 70.

    Speed is how much of the pace the curves allow is legal: the legal drive's
    average over the shape drive's. A road whose curves already hold you near
    its limit (the Tail of the Dragon at 30 mph) scores high; a straight road
    with a low limit scores low.
    """
    ref = cfg["reference"]
    tw = cfg["twisty_mix"]
    ratio = (
        tw["cornering"] * min(2.0, shape["mean_lat_g"] / ref["mean_lat_g"])
        + tw["braking"] * min(2.0, shape["braking_ms_per_km"] / ref["braking_ms_per_km"])
        + tw["transitions"] * min(2.0, shape["transitions_per_km"] / ref["transitions_per_km"])
    )
    # Smooth scale: a road that matches the track average scores about 70,
    # leaving room above for roads that work the car harder than that.
    twisty = 100 * (1 - np.exp(-ratio / cfg["track_ratio_scale"]))
    sp = cfg["speed"]
    fit = min(1.0, legal["avg_speed_ms"] / max(shape["avg_speed_ms"], 0.1))
    speed = 100 * (fit - sp["fit_zero"]) / (sp["fit_full"] - sp["fit_zero"])
    return {
        "twisty": float(np.clip(twisty, 0, 100)),
        "speed": float(np.clip(speed, 0, 100)),
        "avg_mph": legal["avg_speed_ms"] / MPH,
        "limit_fit": fit,
    }
