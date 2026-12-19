"""Frozen constants for the isolated pick / ticket / bank / learning engine.

Nothing in this package reads bookmaker prices, the web app or the forward
reconstruction records.  These values are the whole behavioural contract: the
selection checks are never relaxed, so every threshold lives here once.
"""
from __future__ import annotations

from pathlib import Path

# --- selection price band and stand-out / team-record checks -----------------
FAIR_MIN = 1.35
FAIR_MAX = 3.50
LIFT_MIN = 1.10
TEAM_N_MIN = 8
TEAM_DEV_MAX = 0.08
TEAM_SHRINK_K = 20

# --- tier quotas and spread caps --------------------------------------------
TIERS = (
    {"name": "Solid", "fair_min": 1.35, "fair_max": 1.60},
    {"name": "Value", "fair_min": 1.60, "fair_max": 2.20},
    {"name": "Upside", "fair_min": 2.20, "fair_max": 3.50},
)
TIER_NAMES = tuple(tier["name"] for tier in TIERS)
TOTAL_PICKS = 20
MAX_PER_LEAGUE = 4
MAX_PER_FAMILY = 8
UPSIDE_CAP = 4
EST_MARGIN = 0.93

# --- daily market families ---------------------------------------------------
# Only markets whose goal condition is "N+" with N >= 1 survive; ranges and
# "0" are excluded, and CORRECT_SCORE is never considered.
MARKET_FAMILIES = (
    "GOAL_RANGE_1H",
    "GOAL_RANGE_2H",
    "GOAL_RANGE_FT",
    "TEAM_GOALS",
    "TEAM_GOALS_HALF",
    "HALF_GOAL_COMBOS",
    "RESULT_AND_GOALS",
    "DC_AND_GOALS",
    "HTFT_AND_GOALS",
)

# --- v4 rules ---------------------------------------------------------------
FOCUS_VERSION = "focus-v1"
FOCUS_FAIR_MIN = 1.80
FOCUS_FAIR_MAX = 2.90
FOCUS_LEARN_FAIR_MIN = 1.50
FOCUS_MIN_N = 60
FOCUS_SHRINK = 200
FOCUS_TOTAL_PICKS = 20
V4_TICKET_TYPES = (
    {"name": "Double", "legs": 2, "price_min": 3.00, "price_max": 4.50},
    {"name": "Treble", "legs": 3, "price_min": 5.00, "price_max": 12.00},
)
V4_STAKE_FRACTION_MAX = 0.01   # at 0% drawdown
V4_STAKE_FRACTION_MIN = 0.005  # at >= 25% drawdown
V4_DRAWDOWN_FLOOR = 0.25
V4_SPLITS = {"Double": 0.60, "Treble": 0.40}

# --- v5 rules ---------------------------------------------------------------
FOCUS_V5_VERSION = "focus-v2"
FOCUS_V5_FAIR_MIN = 1.80
FOCUS_V5_FAIR_MAX = 6.90
FOCUS_V5_ALLOWED_PATH = Path(__file__).resolve().parent / "allowed_markets.json"
V5_TICKET_TYPES = (
    {"name": "Double", "legs": 2},
    {"name": "Treble", "legs": 3},
    {"name": "5-fold", "legs": 5},
)
V5_SPLITS = {"Double": 0.50, "Treble": 0.30, "5-fold": 0.20}

# --- form -------------------------------------------------------------------
FORM_SHORT_WINDOW = 6
FORM_LONG_WINDOW = 12
FORM_MIN_N = 4          # last-6 n below this makes form unavailable (neutral)
FORM_RATIO_MIN = 0.9    # more-goals: last-6 per match must be >= 0.9 x last-12
FORM_RATIO_MAX = 1.1    # fewer-goals: last-6 per match must be <= 1.1 x last-12
FORM_POINTS_MAX = 0.03
FORM_POINTS_SPAN = 0.3  # ratio 0.9 -> 0 points, ratio 1.2 -> full points
UNDER25_STREAK_MIN = 3  # more-goals totals reject an active under-2.5 streak this long
OVER25_STREAK_MIN = 3   # fewer-goals totals reject an active over-2.5 streak this long

# --- tickets ----------------------------------------------------------------
TICKET_TYPES = (
    {"name": "Sure", "min_legs": 1, "max_legs": 3, "fair_min": 1.60, "fair_max": None,
     "leg_pc_min": 0.60, "exclude_tier": None},
    {"name": "Medium", "min_legs": 2, "max_legs": 5, "fair_min": 2.00, "fair_max": 5.00,
     "leg_pc_min": 0.50, "exclude_tier": "Upside"},
    {"name": "Lucky", "min_legs": 2, "max_legs": 8, "fair_min": 5.00, "fair_max": None,
     "leg_pc_min": 0.45, "exclude_tier": None},
)

# --- bank -------------------------------------------------------------------
INITIAL_BANKROLL = 1000.00
STAKE_FRACTION_MAX = 0.02   # at 0% drawdown
STAKE_FRACTION_MIN = 0.005  # at >= 20% drawdown
DRAWDOWN_FLOOR = 0.20
SINGLES_SHARE = 0.60
TICKETS_SHARE = 0.40
SPLITS = {"Sure": 0.50, "Medium": 0.30, "Lucky": 0.20}
SINGLES_KELLY_FRACTION = 0.25
SINGLES_MAX_BANKROLL_SHARE = 0.01

# --- walk-forward learning --------------------------------------------------
LEARNING_VERSION = "engine-learning-v2"
LEARNING_VERSION_V3 = "engine-learning-v3-seeded"
LEARN_MIN_ROWS = 50
LEARN_MIN_DATES = 10
LEARN_SHRINK_K = 200
LEARN_CAP = 0.05

# --- bet-type guard ----------------------------------------------------------
GUARD_MIN_ROWS = 300
GUARD_MIN_DATES = 10
GUARD_RESIDUAL_MAX = -0.03
