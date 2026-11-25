import pytest

from app import catalogue, planner
from app.services import media as library

from cb01_helpers import make_model, option

ROWS = {
    "img1": {"id": "img1", "kind": "image", "mime": "image/png", "name": "one.png", "bytes": 1000},
    "img2": {"id": "img2", "kind": "image", "mime": "image/jpeg", "name": "two.jpg", "bytes": 1000},
    "img3": {"id": "img3", "kind": "image", "mime": "image/webp", "name": "three.webp", "bytes": 1000},
    "big": {"id": "big", "kind": "image", "mime": "image/png", "name": "big.png", "bytes": 30 * 1024 * 1024},
    "vid": {"id": "vid", "kind": "video", "mime": "video/mp4", "name": "clip.mp4", "bytes": 1000, "durationSec": 4},
}


@pytest.fixture
def use(monkeypatch):
    holder = {"model": make_model()}
    monkeypatch.setattr(catalogue, "model", lambda ident: holder["model"] if ident == holder["model"]["id"] else None)
    monkeypatch.setattr(catalogue, "configured", lambda provider: False)
    monkeypatch.setattr(library, "get", lambda ident: ROWS.get(ident))
    monkeypatch.setattr(library, "live_row", lambda ident: None)
    monkeypatch.setattr(library, "linked_original", lambda ident: None)

    def set_model(model=None):
        holder["model"] = model or make_model()
        return holder["model"]

    return set_model


def run(**request):
    request.setdefault("model", "test-model")
    return planner.plan(request)


def codes(result):
    return [(e["field"], e["code"]) for e in result.public["errors"]]


def test_a_simple_prompt_plans_one_call_with_defaults_and_fixed_fields(use):
    result = run(prompt="  a cat  ")
    assert result.ok
    assert result.public["route"] == "maker/make"
    assert result.public["available"] is False
    [call] = result.calls
    assert call["body"] == {"sync_mode": False, "prompt": "a cat", "aspect_ratio": "1:1", "quality": "medium", "enhance": "no"}
    assert call["media"] == {}
    assert result.public["cost"]["usd"] == 0.05


def test_a_count_without_a_batch_field_becomes_separate_jobs_with_rising_seeds(use):
    result = run(prompt="cat", options={"count": 3, "seed": 8})
    assert result.public["jobs"] == 3
    assert [c["body"]["seed"] for c in result.calls] == [8, 9, 0]
    assert all(c["count"] == 1 for c in result.calls)
    assert result.public["cost"]["usd"] == 0.15


def test_rising_seeds_wrap_back_into_the_option_range_above_its_minimum(use):
    model = make_model()
    option(model, "seed").update({"min": 5, "max": 9})
    use(model)
    result = run(prompt="cat", options={"count": 4, "seed": 8})
    assert [c["body"]["seed"] for c in result.calls] == [8, 9, 5, 6]


def test_a_count_with_a_batch_field_is_one_call(use):
    model = make_model()
    option(model, "count")["field"] = "num_images"
    use(model)
    result = run(prompt="cat", options={"count": 3})
    assert result.public["jobs"] == 1
    [call] = result.calls
    assert call["body"]["num_images"] == 3
    assert result.public["cost"]["usd"] == 0.15


def test_reference_images_pick_the_edit_route_and_are_placed_in_order(use):
    result = run(prompt="cat", media={"referenceImages": ["img2", "img1"]})
    assert result.ok
    assert result.public["route"] == "maker/edit"
    [call] = result.calls
    assert call["body"]["image_urls"] == [{"$media": "img2"}, {"$media": "img1"}]
    assert call["media"] == {"image_urls[0]": "img2", "image_urls[1]": "img1"}


def test_too_many_files_keep_the_first_ones_or_are_refused_when_strict(use):
    result = run(prompt="cat", media={"referenceImages": ["img1", "img2", "img3"]})
    assert result.ok
    assert result.calls[0]["media"] == {"image_urls[0]": "img1", "image_urls[1]": "img2"}
    assert result.public["warnings"]
    strict = run(prompt="cat", strategy="strict", media={"referenceImages": ["img1", "img2", "img3"]})
    assert ("referenceImages", "too_many") in codes(strict)
    assert strict.calls == []


def test_a_file_of_the_wrong_kind_or_missing_from_the_library_is_refused(use):
    assert codes(run(prompt="cat", media={"referenceImages": ["vid"]})) == [("referenceImages", "media_kind")]
    assert codes(run(prompt="cat", media={"referenceImages": ["gone"]})) == [("referenceImages", "media_missing")]


def test_media_that_is_not_a_list_of_ids_is_refused(use):
    assert codes(run(prompt="cat", media={"referenceImages": [1, 2]})) == [("referenceImages", "invalid_request")]
    assert codes(run(prompt="cat", media=["img1"])) == [("media", "invalid_request")]


def test_file_type_and_size_limits_are_enforced(use):
    model = make_model()
    model["inputs"]["referenceImages"].update({"types": ["image/png", "image/webp"], "maxMB": 10})
    use(model)
    assert codes(run(prompt="cat", media={"referenceImages": ["img2"]})) == [("referenceImages", "media_type")]
    assert codes(run(prompt="cat", media={"referenceImages": ["big"]})) == [("referenceImages", "media_too_large")]
    assert run(prompt="cat", media={"referenceImages": ["img1", "img3"]}).ok


def test_an_input_the_model_does_not_take_is_left_out_or_refused_when_strict(use):
    result = run(prompt="cat", media={"sourceVideo": ["vid"]})
    assert result.ok
    assert result.public["route"] == "maker/make"
    assert result.public["warnings"]
    assert codes(run(prompt="cat", strategy="strict", media={"sourceVideo": ["vid"]})) == [("sourceVideo", "unsupported")]


def test_a_required_input_missing_is_named(use):
    model = make_model()
    model["inputs"]["referenceImages"]["min"] = 1
    use(model)
    assert codes(run(prompt="cat")) == [("referenceImages", "required")]
    model["inputs"]["referenceImages"]["min"] = 2
    assert codes(run(prompt="cat", media={"referenceImages": ["img1"]})) == [("referenceImages", "too_few")]


def test_an_input_required_without_a_prompt_accepts_either(use):
    model = make_model(prompt={"field": "prompt", "required": False, "maxChars": 20})
    model["inputs"]["referenceImages"]["requiredWithout"] = "prompt"
    use(model)
    assert run(prompt="cat").ok
    assert run(media={"referenceImages": ["img1"]}).ok
    assert ("referenceImages", "required") in codes(run())


def test_a_required_prompt_must_be_written_and_fit_the_limit(use):
    assert codes(run()) == [("prompt", "required")]
    assert codes(run(prompt="   ")) == [("prompt", "required")]
    assert codes(run(prompt="x" * 21)) == [("prompt", "too_long")]
    assert run(prompt="x" * 20).ok
    assert sorted(codes(run(prompt=42))) == [("prompt", "invalid_request"), ("prompt", "required")]


def test_a_prompt_for_a_model_without_one_is_dropped_or_refused_when_strict(use):
    use(make_model(prompt={"field": None, "required": False, "maxChars": None}))
    result = run(prompt="cat", media={"referenceImages": ["img1"]})
    assert result.ok
    assert "prompt" not in result.calls[0]["body"]
    assert result.public["warnings"]
    strict = run(prompt="cat", strategy="strict", media={"referenceImages": ["img1"]})
    assert codes(strict) == [("prompt", "unsupported")]


def test_an_unknown_model_or_strategy_or_a_non_object_is_refused(use):
    unknown = run(model="no-such-model", prompt="cat")
    assert codes(unknown) == [("model", "unknown_model")]
    assert unknown.public["cost"]["usd"] is None
    assert ("strategy", "invalid_strategy") in codes(run(prompt="cat", strategy="sideways"))
    bad = planner.plan(["not", "an", "object"])
    assert not bad.ok
    assert codes(bad) == [("request", "invalid_request")]


def test_a_model_on_another_page_is_refused(use):
    assert codes(run(prompt="cat", page="video")) == [("page", "wrong_page")]
    assert run(prompt="cat", page="image").ok


def test_the_strategy_argument_applies_when_the_request_names_none(use):
    result = planner.plan({"model": "test-model", "prompt": "cat", "options": {"quality": "max"}}, "strict")
    assert codes(result) == [("quality", "unsupported_value")]


def test_a_route_with_a_nested_body_holds_the_prompt_and_media_inside(use):
    model = make_model()
    model["routes"][0]["body"] = "input"
    model["routes"][0]["fixed"] = {"mode": "edit"}
    use(model)
    [call] = run(prompt="cat", media={"referenceImages": ["img1"]}).calls
    assert call["body"]["input"] == {"mode": "edit", "prompt": "cat", "image_urls": [{"$media": "img1"}]}
    assert call["media"] == {"input.image_urls[0]": "img1"}
    assert call["body"]["quality"] == "medium"


def test_estimate_prices_without_files_or_a_prompt(use):
    assert planner.estimate("test-model", {"count": 2})["usd"] == 0.1
    assert planner.estimate("no-such-model")["usd"] is None
    assert planner.estimate("test-model", "junk")["usd"] == 0.05


def test_the_plan_route_answers_for_the_real_catalogue(client):
    response = client.post("/api/plan", json={"model": "no-such-model"})
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is False
    assert body["errors"][0]["code"] == "unknown_model"
