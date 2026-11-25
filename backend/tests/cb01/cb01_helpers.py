import copy

BASE_MODEL = {
    "id": "test-model",
    "label": "Test Model",
    "family": "Test",
    "maker": "Maker",
    "blurb": "A model used by the tests.",
    "kind": "image",
    "pages": ["image"],
    "provider": "fal",
    "tier": "current",
    "released": "2025-01",
    "docs": "https://example.invalid/docs",
    "expectedSec": 10,
    "prompt": {"field": "prompt", "required": True, "maxChars": 20},
    "inputs": {"referenceImages": {"min": 0, "max": 2}},
    "routes": [
        {"endpoint": "maker/edit", "when": {"referenceImages": True}, "media": {"referenceImages": {"field": "image_urls", "list": True}}},
        {"endpoint": "maker/make", "when": {}, "media": {}},
    ],
    "options": [
        {"key": "aspectRatio", "field": "aspect_ratio", "type": "enum", "values": ["16:9", "1:1", "9:16"], "default": "1:1"},
        {"key": "quality", "field": "quality", "type": "enum", "values": ["low", "medium", "high"], "default": "medium"},
        {"key": "count", "field": None, "type": "int", "min": 1, "max": 4, "default": 1},
        {"key": "seed", "field": "seed", "type": "int", "min": 0, "max": 9},
        {"key": "steps", "field": "steps", "type": "int", "min": 2, "max": 20, "step": 3},
        {"key": "guidance", "field": "guidance", "type": "number", "min": 0, "max": 10},
        {"key": "promptEnhance", "field": "enhance", "type": "bool", "default": False, "wire": {"true": "yes", "false": "no"}},
        {"key": "negativePrompt", "field": "negative_prompt", "type": "string"},
    ],
    "fixed": {"sync_mode": False},
    "outputs": {"kind": "image", "paths": ["images[].url"]},
    "price": {"unit": "image", "usd": 0.05, "multiply": ["count"]},
}


def make_model(**changes) -> dict:
    model = copy.deepcopy(BASE_MODEL)
    for key, value in changes.items():
        if value is None and key in model:
            del model[key]
        else:
            model[key] = value
    return model


def option(model: dict, key: str) -> dict:
    return next(o for o in model["options"] if o["key"] == key)
