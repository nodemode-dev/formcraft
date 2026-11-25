import pytest

from app.planner import body as body_mod
from app.planner import size

from cb01_helpers import make_model, option


def check(w, h, ratio, rule=size.RULE):
    assert w % rule["multiple"] == 0 and h % rule["multiple"] == 0
    assert max(w, h) <= rule["maxEdge"]
    assert w * h <= rule["maxPixels"]
    assert w / h == pytest.approx(ratio, rel=0.05)


def test_a_square_one_k_is_1024_on_each_side():
    assert size.dimensions("1k", 1.0, size.RULE) == (1024, 1024)


def test_a_tier_is_read_without_case_or_spaces():
    assert size.dimensions(" 2K ", 1.0, size.RULE) == (2048, 2048)


@pytest.mark.parametrize("ratio", [16 / 9, 9 / 16, 4 / 3, 21 / 9])
def test_a_small_wide_size_grows_to_the_minimum_pixel_count(ratio):
    w, h = size.dimensions("1k", ratio, size.RULE)
    check(w, h, ratio)
    assert w * h >= size.RULE["minPixels"]


@pytest.mark.parametrize("tier", ["4k", "8k", "100k"])
def test_a_large_size_shrinks_under_the_pixel_and_edge_limits(tier):
    w, h = size.dimensions(tier, 1.0, size.RULE)
    check(w, h, 1.0)
    assert w * h > size.RULE["maxPixels"] - 2 * 16 * 3840


def test_a_model_rule_overrides_the_default_limits():
    rule = {**size.RULE, "multiple": 64, "maxEdge": 1024}
    w, h = size.dimensions("2k", 16 / 9, rule)
    assert w == 1024
    assert w % 64 == 0 and h % 64 == 0


@pytest.mark.parametrize("tier,ratio", [("large", 1.0), ("2", 1.0), ("k", 1.0), ("1k", 4.0), ("1k", 0.25)])
def test_an_unreadable_tier_or_too_extreme_a_shape_gives_no_size(tier, ratio):
    assert size.dimensions(tier, ratio, size.RULE) is None


def sized_model():
    model = make_model()
    model["options"].append({"key": "resolution", "field": None, "type": "enum", "values": ["1K", "2K"], "default": "1K"})
    option(model, "aspectRatio")["field"] = "image_size"
    return model


def test_apply_writes_width_and_height_into_the_ratio_field():
    out = {}
    size.apply(sized_model(), None, {"resolution": "1K", "aspectRatio": "1:1"}, out, body_mod.put)
    assert out == {"image_size": {"width": 1024, "height": 1024}}


def test_apply_does_nothing_when_the_resolution_is_sent_itself():
    model = sized_model()
    option(model, "resolution")["field"] = "resolution"
    out = {}
    size.apply(model, None, {"resolution": "1K", "aspectRatio": "1:1"}, out, body_mod.put)
    assert out == {}


def test_apply_does_nothing_for_an_unreadable_ratio_or_a_missing_choice():
    out = {}
    size.apply(sized_model(), None, {"resolution": "1K", "aspectRatio": "auto"}, out, body_mod.put)
    size.apply(sized_model(), None, {"aspectRatio": "1:1"}, out, body_mod.put)
    assert out == {}


def test_put_creates_nested_objects_and_replaces_non_objects_on_the_way():
    target = {"a": 5}
    body_mod.put(target, "a.b.c", 1)
    body_mod.put(target, "x", 2)
    assert target == {"a": {"b": {"c": 1}}, "x": 2}
