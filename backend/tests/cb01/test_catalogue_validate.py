import json

import pytest

from app import catalogue
from app.catalogue import validate, vocab

from cb01_helpers import make_model, option


def problems(model):
    return validate.check_model(model).problems


def where(model):
    return [p.split(":", 1)[0] for p in problems(model)]


def good_file(**changes):
    doc = {"schema": vocab.SCHEMA, "group": "image", "checked": "2025-01-31", "defaults": {"image": "test-model"}, "models": []}
    doc.update(changes)
    return doc


def test_the_reference_model_has_no_problems():
    assert problems(make_model()) == []


def test_a_well_formed_file_has_no_problems_and_a_misnamed_one_only_a_note():
    assert validate.check_file(good_file(), "image").problems == []
    found = validate.check_file(good_file(), "video")
    assert found.problems == []
    assert found.notes and found.notes[0].startswith("group:")


@pytest.mark.parametrize(
    "changes,field",
    [
        ({"schema": 2}, "schema"),
        ({"group": "sound"}, "group"),
        ({"checked": "31-01-2025"}, "checked"),
        ({"defaults": []}, "defaults"),
        ({"defaults": {"gallery": "x"}}, "defaults"),
        ({"defaults": {"image": " "}}, "defaults"),
        ({"models": {}}, "models"),
    ],
)
def test_file_level_faults_are_named(changes, field):
    assert [p.split(":")[0] for p in validate.check_file(good_file(**changes), "image").problems] == [field]


def test_a_file_that_is_not_an_object_is_refused():
    assert validate.check_file([], None).problems == ["file: the top level is not an object"]


def test_an_entry_that_is_not_an_object_is_refused():
    assert validate.check_model("x").problems == ["entry: is not an object"]


@pytest.mark.parametrize("ident", ["Upper-Case", "double--dash", "-lead", "trail-", "with_underscore", "", None, 5])
def test_ids_must_be_lower_case_kebab_text(ident):
    assert "id" in where(make_model(id=ident))


@pytest.mark.parametrize(
    "changes,field",
    [
        ({"label": " "}, "label"),
        ({"kind": "hologram"}, "kind"),
        ({"pages": []}, "pages"),
        ({"pages": ["gallery"]}, "pages"),
        ({"provider": "elsewhere"}, "provider"),
        ({"tier": "legacy"}, "tier"),
        ({"expectedSec": 0}, "expectedSec"),
        ({"expectedSec": True}, "expectedSec"),
        ({"note": 5}, "note"),
        ({"fixed": {"bad key": 1}}, "fixed"),
        ({"sizeRule": {"multiple": 0}}, "sizeRule"),
        ({"sizeRule": {"unknown": 3}}, "sizeRule"),
    ],
)
def test_top_level_model_faults_are_named(changes, field):
    assert field in where(make_model(**changes))


def test_soft_issues_are_notes_not_problems():
    found = validate.check_model(make_model(blurb="x" * 91, docs="ftp-ish", released="2025"))
    assert found.problems == []
    assert {n.split(":")[0] for n in found.notes} >= {"blurb", "docs", "released"}


def test_prompt_rules():
    assert "prompt" in where(make_model(prompt={"field": None, "required": True, "maxChars": None}))
    assert "prompt.required" in where(make_model(prompt={"field": "prompt", "required": "yes", "maxChars": 5}))
    assert "prompt.maxChars" in where(make_model(prompt={"field": "prompt", "required": True, "maxChars": 0}))
    assert "prompt.field" in where(make_model(prompt={"required": True, "maxChars": 5}))
    assert "prompt" in where(make_model(prompt="prompt"))


def test_input_rules():
    def with_input(spec, name="referenceImages"):
        model = make_model()
        model["inputs"] = {name: spec}
        if name != "referenceImages":
            model["routes"] = [{"endpoint": "maker/make", "when": {}, "media": {}}]
        return where(model)

    assert "inputs.referenceImages.max" in with_input({"min": 0, "max": 0})
    assert "inputs.referenceImages" in with_input({"min": 3, "max": 2})
    assert "inputs.referenceImages.maxMB" in with_input({"min": 0, "max": 1, "maxMB": -1})
    assert "inputs.referenceImages.types" in with_input({"min": 0, "max": 1, "types": ["png"]})
    assert "inputs.referenceImages.requiredWithout" in with_input({"min": 0, "max": 1, "requiredWithout": "mask"})
    assert "inputs.referenceImages.edit" in with_input({"min": 0, "max": 1, "edit": "white"})
    assert "inputs.mask.edit" in with_input({"min": 0, "max": 1, "edit": "grey"}, "mask")
    assert "inputs.photo" in with_input({"min": 0, "max": 1}, "photo")


def test_option_rules():
    def with_options(*opts):
        model = make_model()
        model["options"] = list(opts)
        model["price"] = {"unit": "image", "usd": 0.05}
        return where(model)

    assert "options[seed]" in with_options({"key": "seed", "field": "s", "type": "int"}, {"key": "seed", "field": "t", "type": "int"})
    assert "options[shiny]" in with_options({"key": "shiny", "field": "s", "type": "bool"})
    assert "options[shiny].label" in with_options({"key": "shiny", "custom": True, "field": "s", "type": "bool"})
    assert "options[seed].field" in with_options({"key": "seed", "type": "int"})
    assert "options[seed].type" in with_options({"key": "seed", "field": "s", "type": "float"})
    assert "options[style].values" in with_options({"key": "style", "field": "s", "type": "enum", "values": []})
    assert "options[style].values" in with_options({"key": "style", "field": "s", "type": "enum", "values": ["a", "a"]})
    assert "options[style].default" in with_options({"key": "style", "field": "s", "type": "enum", "values": [1, 2], "default": "1"})
    assert "options[steps]" in with_options({"key": "steps", "field": "s", "type": "int", "min": 5, "max": 1})
    assert "options[steps].step" in with_options({"key": "steps", "field": "s", "type": "int", "min": 1, "max": 5, "step": 0})
    assert "options[steps].min" in with_options({"key": "steps", "field": "s", "type": "int", "min": 1.5, "max": 5})
    assert "options[steps].default" in with_options({"key": "steps", "field": "s", "type": "int", "min": 1, "max": 5, "default": 9})
    assert "options[count].min" in with_options({"key": "count", "field": None, "type": "int", "min": 0, "max": 4})
    assert "options[count].max" in with_options({"key": "count", "field": None, "type": "int", "min": 1})
    assert "options[audio].default" in with_options({"key": "audio", "field": "a", "type": "bool", "default": "on"})
    assert "options[style].default" in with_options({"key": "style", "field": "s", "type": "string", "default": 3})
    assert "options[audio].advanced" in with_options({"key": "audio", "field": "a", "type": "bool", "advanced": "yes"})
    assert "options[audio].requires" in with_options({"key": "audio", "field": "a", "type": "bool", "requires": {"quality": ["high"]}})


def test_an_option_naming_an_unknown_route_is_a_problem():
    model = make_model()
    option(model, "seed")["routes"] = ["maker/nowhere"]
    assert "options[seed].routes" in where(model)


def test_route_rules():
    model = make_model()
    model["routes"][0]["media"] = {}
    assert any(w.startswith("routes[0]") for w in where(model))
    model = make_model(routes=[])
    assert "routes" in where(model)
    model = make_model()
    model["routes"][1]["options"] = ["lyrics"]
    assert "routes[1] (maker/make).options" in where(model)
    model = make_model()
    model["routes"][0]["when"] = {"referenceImages": {"min": 0}}
    assert "routes[0] (maker/edit).when" in where(model)
    model = make_model()
    model["routes"][1]["prompt"] = "no"
    assert "routes[1] (maker/make).prompt" in where(model)
    model = make_model()
    model["routes"][0]["media"]["referenceImages"] = {"field": "image_urls"}
    assert "routes[0] (maker/edit).media" in where(model)


def test_output_rules():
    assert "outputs.kind" in where(make_model(outputs={"kind": "video", "paths": ["video.url"]}))
    assert "outputs.paths" in where(make_model(outputs={"kind": "image", "paths": []}))
    assert "outputs.paths" in where(make_model(outputs={"kind": "image", "paths": ["a..b"]}))
    assert "outputs.fallback" in where(make_model(outputs={"kind": "image", "paths": ["a"], "fallback": ["b"]}))
    assert where(make_model(outputs={"kind": "image", "paths": ["a[].b"], "extra": ["b"], "fallback": ["b"]})) == []


def test_price_rules():
    assert "price.unit" in where(make_model(price={"unit": "hour", "usd": 1}))
    assert "price.usd" in where(make_model(price={"unit": "image", "usd": -1}))
    assert "price.usd" in where(make_model(price={"unit": "image"}))
    assert "price.minimum" in where(make_model(price={"unit": "image", "usd": 1, "minimum": "low"}))
    assert "price.add[0].per" in where(make_model(price={"unit": "image", "usd": 1, "add": [{"when": {}, "usd": 1}]}))
    assert "price.by[0].usd" in where(make_model(price={"unit": "image", "usd": 1, "by": [{"when": {}}]}))
    assert "price.by[0]" in where(make_model(price={"unit": "image", "usd": 1, "by": [{"when": {"quality": {"a": 1}}, "usd": 1}]}))
    assert "price.lengthTiers" in where(make_model(price={"unit": "video", "usd": 1, "lengthTiers": [{"overSec": 5, "factor": 0}]}))
    assert where(make_model(price={"unit": "image", "usd": 1, "by": [{"when": {}, "usd": None}]})) == []


def test_every_shipped_catalogue_file_and_entry_passes_the_validator():
    for path in sorted(catalogue.DATA_DIR.glob("*.json")):
        doc = json.loads(path.read_text(encoding="utf-8"))
        assert validate.check_file(doc, path.stem).problems == [], path.name
        for entry in doc["models"]:
            assert validate.check_model(entry).problems == [], entry.get("id")


def test_loading_the_catalogue_rejects_nothing_and_indexes_by_normal_id(data_dir):
    report = catalogue.load()
    assert report["rejected"] == []
    assert report["models"] > 0
    first = catalogue.models()[0]
    assert catalogue.model(" " + first["id"].upper().replace("-", "_") + " ") is first
    assert catalogue.model("") is None and catalogue.model(None) is None
    for page, ident in catalogue.defaults().items():
        assert page in catalogue.model(ident)["pages"]


def test_the_window_copy_hides_wire_details(data_dir):
    listing = catalogue.window_models()
    assert listing["schema"] == vocab.SCHEMA
    for m in listing["models"]:
        assert all(not ({"field", "wire", "routes"} & set(o)) for o in m["options"])
        assert set(m["outputs"]) == {"kind"}
        assert all(set(r) <= {"when", "prompt"} for r in m["routes"])
