from decimal import Decimal

import pytest

from app.planner import pricing as p


def model(price):
    return {"price": price}


def test_ceil_cent_always_rounds_up_to_the_next_cent():
    assert p.ceil_cent(Decimal("0.001")) == Decimal("0.01")
    assert p.ceil_cent(Decimal("1.10")) == Decimal("1.10")
    assert p.ceil_cent(Decimal("1.101")) == Decimal("1.11")


def test_money_shows_at_least_two_places_and_keeps_finer_ones():
    assert p.money(Decimal("1")) == "$1.00"
    assert p.money(Decimal("0.5")) == "$0.50"
    assert p.money(Decimal("0.0035")) == "$0.0035"
    assert p.money(Decimal("100")) == "$100.00"


def test_plain_trims_trailing_zeros():
    assert p.plain(Decimal("4.00")) == "4"
    assert p.plain(Decimal("2.50")) == "2.5"
    assert p.plain(Decimal("10")) == "10"


def test_matches_compares_options_without_case_and_accepts_lists():
    assert p.matches({"resolution": "4k"}, {"resolution": "4K"}, {})
    assert p.matches({"resolution": ["2K", "4K"]}, {"resolution": "4K"}, {})
    assert not p.matches({"resolution": "4K"}, {"resolution": "1K"}, {})
    assert not p.matches({"resolution": "4K"}, {}, {})
    assert p.matches({}, {}, {})


def test_a_true_rule_on_a_non_bool_option_means_the_option_is_set():
    assert p.matches({"negativePrompt": True}, {"negativePrompt": "blur"}, {})
    assert not p.matches({"negativePrompt": True}, {"negativePrompt": ""}, {})
    assert p.matches({"negativePrompt": False}, {}, {})


def test_input_conditions_count_files():
    when = {"inputs": {"referenceImages": True, "mask": False, "views": {"min": 2}}}
    assert p.matches(when, {}, {"referenceImages": 1, "views": 2})
    assert not p.matches(when, {}, {"referenceImages": 1, "views": 1})
    assert not p.matches(when, {}, {"referenceImages": 1, "mask": 1, "views": 3})
    assert not p.matches(when, {}, {"views": 3})


def test_a_per_image_price_multiplies_by_the_count_in_the_batch():
    cost = p.cost(model({"unit": "image", "usd": 0.15, "multiply": ["count"]}), {}, {}, 1, 3, None)
    assert cost["usd"] == 0.45
    assert cost["perJob"] == 0.45
    assert cost["exact"] is False
    assert "3 images" in cost["basis"]


def test_several_jobs_multiply_the_per_job_price():
    cost = p.cost(model({"unit": "image", "usd": 0.1}), {}, {}, 4, 1, None)
    assert cost["usd"] == 0.4
    assert cost["perJob"] == 0.1


def test_the_first_matching_rule_sets_the_rate():
    price = {"unit": "image", "usd": 0.15, "by": [{"when": {"resolution": "4K"}, "usd": 0.3}, {"when": {}, "usd": 0.2}]}
    assert p.cost(model(price), {"resolution": "4K"}, {}, 1, 1, None)["usd"] == 0.3
    assert p.cost(model(price), {"resolution": "1K"}, {}, 1, 1, None)["usd"] == 0.2


def test_a_rule_with_no_price_makes_the_estimate_unknown():
    price = {"unit": "image", "usd": 0.15, "by": [{"when": {"resolution": "4K"}, "usd": None}]}
    cost = p.cost(model(price), {"resolution": "4K"}, {}, 1, 1, None)
    assert cost["usd"] is None and cost["perJob"] is None
    assert cost["basis"] == p.NO_PRICE


def test_a_price_per_second_multiplies_by_the_duration():
    price = {"unit": "second", "usd": 0.1, "multiply": ["durationSec"]}
    cost = p.cost(model(price), {"durationSec": 5}, {}, 1, 1, None)
    assert cost["usd"] == 0.5
    assert "length is not known" not in cost["basis"]


def test_a_price_per_second_without_a_duration_quotes_one_second_and_says_so():
    cost = p.cost(model({"unit": "second", "usd": 0.1}), {}, {}, 1, 1, None)
    assert cost["usd"] == 0.1
    assert "(the length is not known yet)" in cost["basis"]


def test_a_price_per_minute_converts_seconds_to_minutes():
    price = {"unit": "minute", "usd": 0.6, "multiply": ["durationSec"]}
    assert p.cost(model(price), {"durationSec": 30}, {}, 1, 1, None)["usd"] == 0.3


def test_a_missing_multiplier_option_makes_the_estimate_unknown():
    price = {"unit": "second", "usd": 0.1, "multiply": ["durationSec"]}
    assert p.cost(model(price), {}, {}, 1, 1, None)["usd"] is None
    assert p.cost(model(price), {"durationSec": True}, {}, 1, 1, None)["usd"] is None


def test_a_megapixel_price_reads_the_size_table_without_case():
    price = {"unit": "megapixel", "usd": 0.02, "megapixels": {"1k": 1, "4K": 16}}
    assert p.cost(model(price), {"resolution": "4k"}, {}, 1, 1, None)["usd"] == 0.32
    assert p.cost(model(price), {"resolution": "8K"}, {}, 1, 1, None)["usd"] is None


def test_a_character_price_scales_per_thousand_and_needs_the_length():
    price = {"unit": "1k-characters", "usd": 0.3}
    cost = p.cost(model(price), {}, {}, 1, 1, 2500)
    assert cost["usd"] == 0.75
    assert "2,500 characters" in cost["basis"]
    assert p.cost(model(price), {}, {}, 1, 1, None)["usd"] is None


def test_extra_charges_apply_per_request_or_per_unit():
    price = {
        "unit": "image",
        "usd": 0.1,
        "multiply": ["count"],
        "add": [{"when": {"promptEnhance": True}, "usd": 0.01, "per": "request"}, {"when": {"quality": "high"}, "usd": 0.05, "per": "unit"}],
    }
    plain_cost = p.cost(model(price), {"promptEnhance": False}, {}, 1, 2, None)
    assert plain_cost["usd"] == 0.2
    both = p.cost(model(price), {"promptEnhance": True, "quality": "high"}, {}, 1, 2, None)
    assert both["usd"] == 0.31
    assert "plus $0.11 extra" in both["basis"]


def test_a_minimum_charge_lifts_a_small_amount_and_is_named():
    price = {"unit": "second", "usd": 0.01, "multiply": ["durationSec"], "minimum": 0.25}
    cost = p.cost(model(price), {"durationSec": 3}, {}, 1, 1, None)
    assert cost["usd"] == 0.25
    assert "(minimum charge)" in cost["basis"]
    above = p.cost(model(price), {"durationSec": 100}, {}, 1, 1, None)
    assert above["usd"] == 1.0
    assert "minimum" not in above["basis"]


def test_fractions_of_a_cent_round_up_in_the_total():
    cost = p.cost(model({"unit": "image", "usd": 0.0035}), {}, {}, 3, 1, None)
    assert cost["usd"] == 0.02
    assert cost["perJob"] == 0.01


@pytest.mark.parametrize("unit,n,word", [("mesh", 1, "1 mesh"), ("mesh", 2, "2 meshes"), ("video", 2, "2 videos"), ("world", 1, "1 world")])
def test_the_basis_names_the_units_in_singular_or_plural(unit, n, word):
    cost = p.cost(model({"unit": unit, "usd": 1}), {}, {}, n, 1, None)
    assert cost["basis"].startswith(word + " at $1.00")


def test_no_price_at_all_is_unknown():
    assert p.cost({}, {}, {}, 1, 1, None) == p.unknown()
    assert p.unknown("why")["basis"] == "why"
