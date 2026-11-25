import pytest

from app.planner import options as o
from app.planner.ctx import Ctx

from cb01_helpers import make_model, option


def resolve(raw, strategy="upgrade", model=None, route=None):
    ctx = Ctx(strategy)
    final = o.resolve(model or make_model(), route, raw, ctx)
    return final, ctx


def codes(ctx):
    return [(e["field"], e["code"]) for e in ctx.errors]


def test_same_compares_numbers_by_value_and_text_without_case_or_spaces():
    assert o.same(1, 1.0)
    assert o.same(" High ", "high")
    assert o.same("2", 2)
    assert not o.same(True, 1)
    assert not o.same(0, False)
    assert o.same(False, False)


def test_blank_covers_none_whitespace_and_empty_containers_but_not_zero():
    assert all(o.blank(v) for v in (None, "", "   ", [], {}))
    assert not any(o.blank(v) for v in (0, False, "x", [0]))


@pytest.mark.parametrize("text,value", [("16:9", 16 / 9), ("4 / 3", 4 / 3), ("2x1", 2.0), ("1.5:1", 1.5)])
def test_ratio_reads_the_common_spellings(text, value):
    assert o.ratio(text) == pytest.approx(value)


@pytest.mark.parametrize("text", ["0:9", "9:0", "wide", "16:9:1", "-1:2", "auto"])
def test_ratio_refuses_zero_and_malformed_values(text):
    assert o.ratio(text) is None


def test_rank_orders_quality_words_pixel_heights_and_kilo_sizes():
    assert o.rank("quality", "LOW") < o.rank("quality", "high") < o.rank("quality", "max")
    assert o.rank("resolution", "1080p") == 1080
    assert o.rank("resolution", "2K") == 2000
    assert o.rank("resolution", "1.5k") == 1500
    assert o.rank("quality", "ultra") is None
    assert o.rank("seed", True) is None


def test_nearest_moves_up_when_upgrading_and_down_when_downgrading():
    values = ["480p", "720p", "1080p"]
    assert o.nearest("resolution", values, "900p", "upgrade") == "1080p"
    assert o.nearest("resolution", values, "900p", "downgrade") == "720p"
    assert o.nearest("resolution", values, "4000p", "upgrade") == "1080p"
    assert o.nearest("resolution", values, "100p", "downgrade") == "480p"


def test_nearest_aspect_ratio_is_the_closest_shape_on_a_log_scale():
    assert o.nearest("aspectRatio", ["16:9", "1:1", "9:16"], "2:1", "downgrade") == "16:9"
    assert o.nearest("aspectRatio", ["16:9", "1:1", "9:16"], "1:3", "upgrade") == "9:16"
    assert o.nearest("aspectRatio", ["auto"], "2:1", "upgrade") is o.MISSING


def test_defaults_fill_in_options_that_were_not_given():
    final, ctx = resolve({})
    assert final == {"aspectRatio": "1:1", "quality": "medium", "count": 1, "promptEnhance": False}
    assert ctx.errors == [] and ctx.warnings == []


def test_an_enum_value_is_matched_without_case_and_returned_as_catalogued():
    final, _ = resolve({"quality": " HIGH "})
    assert final["quality"] == "high"


def test_auto_on_an_enum_without_auto_falls_back_to_the_default_silently():
    final, ctx = resolve({"aspectRatio": "auto"})
    assert final["aspectRatio"] == "1:1"
    assert ctx.warnings == []


def test_an_unoffered_enum_value_takes_the_nearest_one_with_a_warning():
    final, ctx = resolve({"aspectRatio": "21:9"})
    assert final["aspectRatio"] == "16:9"
    assert len(ctx.warnings) == 1


def test_strict_refuses_an_unoffered_enum_value():
    final, ctx = resolve({"quality": "max"}, "strict")
    assert "quality" not in final
    assert codes(ctx) == [("quality", "unsupported_value")]


def test_an_unrankable_enum_value_falls_back_to_the_default():
    final, ctx = resolve({"quality": "ultra"})
    assert final["quality"] == "medium"
    assert ctx.warnings


@pytest.mark.parametrize("strategy,expected", [("upgrade", 8), ("downgrade", 5)])
def test_a_number_between_steps_rounds_by_strategy_from_the_minimum(strategy, expected):
    final, ctx = resolve({"steps": 6}, strategy)
    assert final["steps"] == expected
    assert ctx.warnings


def test_a_number_above_the_maximum_is_clamped_to_the_last_step_below_it():
    final, _ = resolve({"steps": 100})
    assert final["steps"] == 20
    assert (20 - 2) % 3 == 0


def test_a_number_below_the_minimum_is_raised_to_it():
    final, _ = resolve({"guidance": -5})
    assert final["guidance"] == 0.0


def test_a_whole_number_option_rounds_fractions_up_when_upgrading():
    final, _ = resolve({"seed": "3.2"})
    assert final["seed"] == 4
    assert isinstance(final["seed"], int)


def test_a_number_given_as_text_is_accepted_exactly():
    final, ctx = resolve({"guidance": "2.5"})
    assert final["guidance"] == 2.5
    assert ctx.warnings == []


@pytest.mark.parametrize("value", ["lots", True, float("inf"), float("nan"), [1]])
def test_a_value_that_is_not_a_finite_number_is_refused(value):
    final, ctx = resolve({"guidance": value})
    assert "guidance" not in final
    assert codes(ctx) == [("guidance", "invalid_value")]


@pytest.mark.parametrize("value", [0, -2])
def test_a_count_below_one_is_refused(value):
    _, ctx = resolve({"count": value})
    assert codes(ctx) == [("count", "invalid_count")]


def test_strict_refuses_a_count_above_the_maximum():
    final, ctx = resolve({"count": 9}, "strict")
    assert "count" not in final
    assert codes(ctx) == [("count", "unsupported_value")]


def test_a_bool_option_takes_only_true_or_false():
    final, _ = resolve({"promptEnhance": True})
    assert final["promptEnhance"] is True
    _, ctx = resolve({"promptEnhance": "yes"})
    assert codes(ctx) == [("promptEnhance", "invalid_value")]


def test_a_text_option_is_trimmed_and_must_be_text():
    final, _ = resolve({"negativePrompt": "  blur  "})
    assert final["negativePrompt"] == "blur"
    _, ctx = resolve({"negativePrompt": 5})
    assert codes(ctx) == [("negativePrompt", "invalid_value")]


def test_an_unknown_option_is_ignored_with_a_warning_or_refused_when_strict():
    final, ctx = resolve({"lyrics": "la la"})
    assert "lyrics" not in final
    assert len(ctx.warnings) == 1
    _, strict = resolve({"lyrics": "la la"}, "strict")
    assert codes(strict) == [("lyrics", "unsupported")]


def test_an_unknown_option_with_a_neutral_value_passes_silently():
    _, ctx = resolve({"audio": False, "background": "auto", "lyrics": ""}, "strict")
    assert ctx.errors == [] and ctx.warnings == []


def test_an_option_the_route_does_not_use_is_dropped():
    route = {"endpoint": "maker/make", "options": ["count"]}
    final, ctx = resolve({"quality": "high", "aspectRatio": "1:1"}, route=route)
    assert "quality" not in final and "aspectRatio" not in final
    assert len(ctx.warnings) == 1
    _, strict = resolve({"quality": "high"}, "strict", route=route)
    assert codes(strict) == [("quality", "unsupported")]


def test_an_option_bound_to_other_routes_is_dropped_for_this_route():
    model = make_model()
    option(model, "seed")["routes"] = ["maker/edit"]
    final, _ = resolve({"seed": 3}, model=model, route={"endpoint": "maker/make"})
    assert "seed" not in final
    final, _ = resolve({"seed": 3}, model=model, route={"endpoint": "maker/edit"})
    assert final["seed"] == 3


def test_an_option_whose_requirement_is_not_met_is_removed():
    model = make_model()
    option(model, "negativePrompt")["requires"] = {"quality": ["high"]}
    final, ctx = resolve({"negativePrompt": "x"}, model=model)
    assert "negativePrompt" not in final
    assert ctx.warnings
    final, _ = resolve({"negativePrompt": "x", "quality": "high"}, model=model)
    assert final["negativePrompt"] == "x"


def test_a_required_option_with_no_value_is_an_error():
    model = make_model()
    option(model, "seed")["required"] = True
    _, ctx = resolve({}, model=model)
    assert codes(ctx) == [("seed", "required")]


def test_split_sends_one_batch_when_the_model_takes_a_count_and_jobs_otherwise():
    model = make_model()
    assert o.split(model, None, {"count": 3}) == (3, 1)
    option(model, "count")["field"] = "num_images"
    assert o.split(model, None, {"count": 3}) == (1, 3)
    assert o.split(model, None, {"count": 0}) == (1, 1)
    assert o.split(model, None, {}) == (1, 1)


def test_wire_translates_values_through_the_table_and_passes_others_through():
    opt = option(make_model(), "promptEnhance")
    assert o.wire(opt, True) == "yes"
    assert o.wire(opt, False) == "no"
    assert o.wire({"wire": {"2": 20}}, 2.0) == 20
    assert o.wire({"wire": {"2": 20}}, 3) == 3
    assert o.wire({}, "x") == "x"
