from datetime import datetime

import pytest

from app.services import naming

MOMENT = datetime(2024, 3, 7, 9, 5, 2)


def test_default_scheme_renders_model_and_full_timestamp():
    assert naming.render("default", model="Flux Pro", name=None, moment=MOMENT) == "flux-pro_2024-03-07-09-05-02"


def test_every_token_is_filled_from_the_moment_and_names():
    scheme = "{name}-{model}-{date}-{YYYY}{YY}{MM}{DD}{HH}{mm}{SS}-{batch_index}"
    text = naming.render(scheme, model="M1", name="My Shot", moment=MOMENT, index=3, count=5)
    assert text == "my-shot-m1-2024-03-07-2024240307090502-3"


def test_batch_index_is_appended_when_the_scheme_lacks_it_and_count_is_above_one():
    assert naming.render("{model}", model="a", name=None, moment=MOMENT, index=2, count=4) == "a_2"
    assert naming.render("{model}", model="a", name=None, moment=MOMENT, index=1, count=1) == "a"


def test_missing_model_falls_back_to_name_then_to_the_app_name():
    assert naming.render("{model}", model=None, name="Cat", moment=MOMENT) == "cat"
    assert naming.render("{model}", model=None, name=None, moment=MOMENT) == "formcraft"
    assert naming.render("{name}", model="x", name="", moment=MOMENT) == "formcraft"


def test_render_never_returns_an_empty_name():
    assert naming.render("...", model="x", name="y", moment=MOMENT) == "formcraft"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Flux Pro 1.1", "flux-pro-1.1"),
        ("Model 2p5 Turbo", "model-2.5-turbo"),
        ("  --Hello__World..  ", "hello-world"),
        ("UPPER/lower\\mixed", "upper-lower-mixed"),
    ],
)
def test_slug_lowers_and_dashes_text(raw, expected):
    assert naming.slug(raw) == expected


def test_slug_uses_the_fallback_for_empty_or_symbol_only_text():
    assert naming.slug(None, "fb") == "fb"
    assert naming.slug("", "fb") == "fb"
    assert naming.slug("!!!", "fb") == "fb"


def test_slug_is_capped_at_eighty_characters():
    assert len(naming.slug("a" * 300)) == 80


def test_clean_replaces_unsafe_characters_and_collapses_dots_and_spaces():
    assert naming.clean('a/b\\c:d*e?f"g<h>i|j`k%l\'m') == "a_b_c_d_e_f_g_h_i_j_k_l_m"
    assert naming.clean("a...b") == "a.b"
    assert naming.clean("  a   b  ") == "a b"
    assert naming.clean("name. . ") == "name"


def test_clean_replaces_control_characters():
    assert naming.clean("a\x00b\x1fc\x7fd") == "a_b_c_d"


@pytest.mark.parametrize("word", ["CON", "con", "Nul.txt", "COM1", "lpt9.png", "aux"])
def test_clean_prefixes_reserved_device_names(word):
    assert naming.clean(word) == "_" + word


def test_clean_leaves_names_that_only_start_with_a_reserved_word():
    assert naming.clean("console") == "console"
    assert naming.clean("COM10") == "COM10"


def test_clean_caps_the_stem_length():
    out = naming.clean("x" * 500)
    assert len(out) == naming.MAX_STEM


def test_validate_scheme_accepts_known_tokens_and_trims():
    assert naming.validate_scheme("  {model}_{date}  ") == "{model}_{date}"
    assert naming.validate_scheme(" default ") == "default"


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "   ",
        "a" * 201,
        "{model}..{date}",
        "{unknown}",
        "{model}{",
        "}{model}",
        "{model}/x",
        "a:b",
        "a%b",
        "a\tb",
        "._",
        "{model",
    ],
)
def test_validate_scheme_refuses_bad_schemes(raw):
    with pytest.raises(naming.SchemeError):
        naming.validate_scheme(raw)


def test_validate_scheme_names_the_unknown_token():
    with pytest.raises(naming.SchemeError, match="zzz"):
        naming.validate_scheme("{model}{zzz}")


def test_validate_scheme_accepts_the_longest_allowed_scheme():
    raw = "a" * naming.MAX_TEMPLATE
    assert naming.validate_scheme(raw) == raw


def test_rendered_names_from_valid_schemes_contain_no_unsafe_characters():
    for scheme in ("default", "{name}_{batch_index}", "shot {YYYY}.{MM}"):
        naming.validate_scheme(scheme)
        out = naming.render(scheme, model='a/b:c"d', name="x<y>z|", moment=MOMENT, index=2, count=3)
        assert not naming.UNSAFE.search(out)
        assert out
