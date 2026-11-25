import json
import sys
from pathlib import Path

import pytest

from app.core.errors import ApiError
from app.services import naming, settings


@pytest.fixture
def home(tmp_path, monkeypatch):
    path = tmp_path / "home"
    path.mkdir()
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: path))
    monkeypatch.setattr(sys, "platform", "linux")
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "xdg-config"))
    return path


def _settings_file(data_dir):
    return data_dir / "settings" / "settings.json"


def test_fresh_settings_have_safe_defaults(data_dir, home):
    got = settings.get()
    assert got["namingScheme"] == naming.DEFAULT_SCHEME
    assert got["autoDownload"] is False
    assert got["askLocation"] is False
    assert got["agentsAllowed"] is False
    assert got["strategy"] == "upgrade"
    assert got["downloadDir"] == str(home / "Downloads")


def test_update_round_trips_every_key_and_writes_the_file(data_dir, home, tmp_path):
    target = tmp_path / "out" / "deep"
    got = settings.update({"downloadDir": str(target), "namingScheme": "{name}_{date}", "autoDownload": True, "askLocation": True, "strategy": "strict", "agentsAllowed": True})
    assert got == {"downloadDir": str(target), "namingScheme": "{name}_{date}", "autoDownload": True, "askLocation": True, "strategy": "strict", "agentsAllowed": True}
    assert target.is_dir()
    stored = json.loads(_settings_file(data_dir).read_text())
    assert stored["version"] == settings.FILE_VERSION
    assert stored["strategy"] == "strict"
    assert settings.download_dir() == target
    assert settings.naming_scheme() == "{name}_{date}"
    assert settings.auto_download() is True
    assert settings.strategy() == "strict"
    assert settings.agents_allowed() is True


def test_partial_update_keeps_other_values(data_dir, home):
    settings.update({"strategy": "downgrade"})
    settings.update({"autoDownload": True})
    got = settings.get()
    assert got["strategy"] == "downgrade"
    assert got["autoDownload"] is True


def test_unknown_key_is_refused_and_nothing_is_written(data_dir, home):
    with pytest.raises(ApiError) as err:
        settings.update({"strategy": "strict", "colour": "red"})
    assert (err.value.status, err.value.code) == (400, "unknown_setting")
    assert "colour" in err.value.message
    assert settings.strategy() == "upgrade"


@pytest.mark.parametrize(
    "partial",
    [
        {"downloadDir": 5},
        {"namingScheme": None},
        {"autoDownload": "yes"},
        {"askLocation": 1},
        {"strategy": "fastest"},
        {"agentsAllowed": "true"},
        {"downloadDir": "relative/folder"},
    ],
)
def test_wrong_types_and_values_are_refused(data_dir, home, partial):
    with pytest.raises(ApiError) as err:
        settings.update(partial)
    assert err.value.status == 400
    assert err.value.code == "invalid_setting"


def test_bad_naming_scheme_has_its_own_code(data_dir, home):
    with pytest.raises(ApiError) as err:
        settings.update({"namingScheme": "{nope}"})
    assert err.value.code == "invalid_naming_scheme"
    assert "nope" in err.value.message


def test_refused_update_leaves_earlier_fields_of_the_same_call_unsaved(data_dir, home):
    with pytest.raises(ApiError):
        settings.update({"autoDownload": True, "strategy": "bogus"})
    assert settings.auto_download() is False


def test_blank_download_dir_returns_to_the_default(data_dir, home, tmp_path):
    settings.update({"downloadDir": str(tmp_path / "x")})
    settings.update({"downloadDir": "   "})
    assert settings.get()["downloadDir"] == str(home / "Downloads")
    assert settings.download_dir() == home / "Downloads"


def test_download_dir_that_cannot_be_created_is_refused(data_dir, home, tmp_path):
    blocker = tmp_path / "file"
    blocker.write_text("x")
    with pytest.raises(ApiError) as err:
        settings.update({"downloadDir": str(blocker / "sub")})
    assert err.value.code == "invalid_setting"


def test_tampered_file_values_fall_back_one_by_one(data_dir, home):
    path = _settings_file(data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"downloadDir": 3, "namingScheme": "a/b", "autoDownload": "yes", "askLocation": True, "strategy": "nope", "agentsAllowed": 1}))
    got = settings.get()
    assert got["namingScheme"] == naming.DEFAULT_SCHEME
    assert got["autoDownload"] is False
    assert got["askLocation"] is True
    assert got["strategy"] == "upgrade"
    assert got["agentsAllowed"] is False
    assert got["downloadDir"] == str(home / "Downloads")


def test_a_non_object_file_gives_defaults(data_dir, home):
    path = _settings_file(data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("[1, 2, 3]")
    assert settings.strategy() == "upgrade"
    assert settings.agents_allowed() is False


def test_xdg_user_dirs_choose_the_download_folder(data_dir, home, tmp_path):
    config_dir = tmp_path / "xdg-config"
    config_dir.mkdir()
    (home / "Fetched").mkdir()
    (config_dir / "user-dirs.dirs").write_text('# comment\nXDG_DOWNLOAD_DIR="$HOME/Fetched"\n')
    assert settings.default_download_dir() == home / "Fetched"


def test_relative_xdg_download_dir_is_ignored(data_dir, home, tmp_path):
    config_dir = tmp_path / "xdg-config"
    config_dir.mkdir()
    (config_dir / "user-dirs.dirs").write_text('XDG_DOWNLOAD_DIR="Fetched"\n')
    assert settings.default_download_dir() == home / "Downloads"


def test_missing_home_falls_back_to_the_data_folder(data_dir, tmp_path, monkeypatch):
    ghost = tmp_path / "ghost" / "home"
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: ghost))
    monkeypatch.setattr(sys, "platform", "linux")
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "none"))
    assert settings.default_download_dir() == data_dir / "downloads"


def test_windows_uses_the_user_profile_downloads(data_dir, home, tmp_path, monkeypatch):
    profile = tmp_path / "profile"
    profile.mkdir()
    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setenv("USERPROFILE", str(profile))
    assert settings.default_download_dir() == profile / "Downloads"


def test_settings_endpoint_is_refused_for_a_foreign_origin(foreign_client):
    for response in (foreign_client.get("/api/settings"), foreign_client.put("/api/settings", json={"agentsAllowed": True})):
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "forbidden_origin"
    assert settings.agents_allowed() is False


def test_settings_endpoint_round_trips_and_reports_errors(client, home):
    response = client.put("/api/settings", json={"strategy": "downgrade"})
    assert response.status_code == 200
    assert response.json()["strategy"] == "downgrade"
    assert client.get("/api/settings").json()["strategy"] == "downgrade"
    bad = client.put("/api/settings", json={"nope": 1})
    assert bad.status_code == 400
    assert bad.json()["error"]["code"] == "unknown_setting"
