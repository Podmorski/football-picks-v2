"""Walk-forward lab rule-sets. LIVE is the committed engine-v2 config, imported.

Every other rule-set is LIVE plus a small, declared set of overrides. The lab
selection driver (pipeline.engine.lab) reads these specs; nothing here changes
the live engine, tickets, stakes, learning or frozen-decision files.
"""
from __future__ import annotations

from . import config

# The 44 goals-only market ids (S4). See data/raw/lab/feasibility.md.
GOALS_ONLY_POOL = (
    "GOAL_RANGE_FT:1+", "GOAL_RANGE_FT:2+", "GOAL_RANGE_FT:3+", "GOAL_RANGE_FT:4+", "GOAL_RANGE_FT:5+",
    "GOAL_RANGE_1H:I1+", "GOAL_RANGE_1H:I2+", "GOAL_RANGE_1H:I3+",
    "GOAL_RANGE_2H:II1+", "GOAL_RANGE_2H:II2+", "GOAL_RANGE_2H:II3+",
    "TEAM_GOALS:I1 1+", "TEAM_GOALS:I1 2+", "TEAM_GOALS:I1 3+",
    "TEAM_GOALS:I2 1+", "TEAM_GOALS:I2 2+", "TEAM_GOALS:I2 3+",
    "TEAM_GOALS_HALF:I1 1+", "TEAM_GOALS_HALF:I1 2+",
    "TEAM_GOALS_HALF:I2 1+", "TEAM_GOALS_HALF:I2 2+",
    "TEAM_GOALS_HALF:II1 1+", "TEAM_GOALS_HALF:II1 2+",
    "TEAM_GOALS_HALF:II2 1+", "TEAM_GOALS_HALF:II2 2+",
    "HALF_GOAL_COMBOS:I1+&II1+", "HALF_GOAL_COMBOS:I1+&II2+", "HALF_GOAL_COMBOS:I1+&II3+",
    "HALF_GOAL_COMBOS:I2+&II1+", "HALF_GOAL_COMBOS:I2+&II2+", "HALF_GOAL_COMBOS:I2+&II3+",
    "RESULT_AND_GOALS:1&2+", "RESULT_AND_GOALS:1&3+", "RESULT_AND_GOALS:X&2+",
    "RESULT_AND_GOALS:2&2+", "RESULT_AND_GOALS:2&3+",
    "DC_AND_GOALS:1X&2+", "DC_AND_GOALS:1X&3+", "DC_AND_GOALS:X2&2+", "DC_AND_GOALS:12&2+",
    "HTFT_AND_GOALS:1-1&2+", "HTFT_AND_GOALS:1-1&3+",
    "HTFT_AND_GOALS:2-2&2+", "HTFT_AND_GOALS:2-2&3+",
)

_TIER_MINS_S3 = {"Solid": 8, "Value": 8, "Upside": 4}

RULESETS = (
    {
        "name": "LIVE",
        "description": "engine-v2 as committed (all markets, chance-ranked, caps only)",
        "fair_min": config.FAIR_MIN, "fair_max": config.FAIR_MAX,
        "lift_min": config.LIFT_MIN, "team_dev_max": config.TEAM_DEV_MAX,
        "form_check": True, "no_checks": False, "tier_mins": None, "pool_ids": None,
        "overrides": (),
    },
    {
        "name": "S1",
        "description": "top 20 by pc within the fair band, no checks, same spread caps",
        "fair_min": config.FAIR_MIN, "fair_max": config.FAIR_MAX,
        "lift_min": config.LIFT_MIN, "team_dev_max": config.TEAM_DEV_MAX,
        "form_check": True, "no_checks": True, "tier_mins": None, "pool_ids": None,
        "overrides": ("no_checks",),
    },
    {
        "name": "S2",
        "description": "LIVE without the form check",
        "fair_min": config.FAIR_MIN, "fair_max": config.FAIR_MAX,
        "lift_min": config.LIFT_MIN, "team_dev_max": config.TEAM_DEV_MAX,
        "form_check": False, "no_checks": False, "tier_mins": None, "pool_ids": None,
        "overrides": ("form_check",),
    },
    {
        "name": "S3",
        "description": "LIVE with tier minimums Solid 8 / Value 8 / Upside 4 (v1-style fill)",
        "fair_min": config.FAIR_MIN, "fair_max": config.FAIR_MAX,
        "lift_min": config.LIFT_MIN, "team_dev_max": config.TEAM_DEV_MAX,
        "form_check": True, "no_checks": False, "tier_mins": _TIER_MINS_S3, "pool_ids": None,
        "overrides": ("tier_mins",),
    },
    {
        "name": "S4",
        "description": "LIVE on the goals-only pool (44 ids)",
        "fair_min": config.FAIR_MIN, "fair_max": config.FAIR_MAX,
        "lift_min": config.LIFT_MIN, "team_dev_max": config.TEAM_DEV_MAX,
        "form_check": True, "no_checks": False, "tier_mins": None, "pool_ids": GOALS_ONLY_POOL,
        "overrides": ("pool_ids",),
    },
    {
        "name": "S5",
        "description": "LIVE with FAIR_MIN 1.50",
        "fair_min": 1.50, "fair_max": config.FAIR_MAX,
        "lift_min": config.LIFT_MIN, "team_dev_max": config.TEAM_DEV_MAX,
        "form_check": True, "no_checks": False, "tier_mins": None, "pool_ids": None,
        "overrides": ("fair_min",),
    },
    {
        "name": "S6",
        "description": "LIVE with TEAM_DEV_MAX 0.06",
        "fair_min": config.FAIR_MIN, "fair_max": config.FAIR_MAX,
        "lift_min": config.LIFT_MIN, "team_dev_max": 0.06,
        "form_check": True, "no_checks": False, "tier_mins": None, "pool_ids": None,
        "overrides": ("team_dev_max",),
    },
    {
        "name": "S7",
        "description": "LIVE with LIFT_MIN 1.20",
        "fair_min": config.FAIR_MIN, "fair_max": config.FAIR_MAX,
        "lift_min": 1.20, "team_dev_max": config.TEAM_DEV_MAX,
        "form_check": True, "no_checks": False, "tier_mins": None, "pool_ids": None,
        "overrides": ("lift_min",),
    },
    {
        "name": "S8",
        "description": "LIVE restricted to fair odds 2.00-3.50, same checks and caps",
        "fair_min": 2.00, "fair_max": config.FAIR_MAX,
        "lift_min": config.LIFT_MIN, "team_dev_max": config.TEAM_DEV_MAX,
        "form_check": True, "no_checks": False, "tier_mins": None, "pool_ids": None,
        "overrides": ("fair_min",),
    },
)

RULESET_BY_NAME = {rule_set["name"]: rule_set for rule_set in RULESETS}
LIVE_NAME = "LIVE"

# Promotion rule, written into summary.json before results.
PROMOTION_RULE = {
    "description": "a rule-set beats LIVE only if all three conditions hold",
    "conditions": [
        "HOLDOUT singles return (ROI) exceeds LIVE by >= 1.0 percentage point with bootstrap P >= 0.90",
        "HOLDOUT max drawdown is not worse than LIVE by more than 5.0 percentage points",
        "TUNE singles return (ROI) is not worse than LIVE",
    ],
    "singles_return_pp": 1.0,
    "bootstrap_p_threshold": 0.90,
    "bootstrap_resamples": 2000,
    "max_drawdown_worse_pp": 5.0,
    "singles_return_definition": "ROI = (singles returned - singles staked) / singles staked, reported as a percentage",
}
