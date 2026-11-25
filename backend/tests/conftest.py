import os
import tempfile
from pathlib import Path

import pytest

_SESSION = Path(tempfile.mkdtemp(prefix="formcraft-tests-"))
os.environ["FORMCRAFT_DATA_DIR"] = str(_SESSION / "data")
os.environ["FORMCRAFT_DIST"] = str(_SESSION / "no-dist")
os.environ["FORMCRAFT_FFMPEG_AUTO"] = "0"
os.environ["XDG_DATA_HOME"] = str(_SESSION / "xdg-data")
os.environ["PYTHON_KEYRING_BACKEND"] = "keyring.backends.null.Keyring"
for _name in (
    "FORMCRAFT_DEV",
    "FORMCRAFT_PORT",
    "FORMCRAFT_PACK_MANIFEST",
    "FORMCRAFT_FFMPEG_RELEASE",
    "FORMCRAFT_PARENT_PID",
    "FORMCRAFT_WATCH_PARENT",
    "FORMCRAFT_LOG_LEVEL",
    "FORMCRAFT_LOG_BYTES",
    "FORMCRAFT_ENCODE_IDLE_SEC",
):
    os.environ.pop(_name, None)

LOOPBACK_PEER = ("127.0.0.1", 50000)
FOREIGN_ORIGIN = "https://foreign.example"


def _base_url() -> str:
    from app.core import config

    return f"http://127.0.0.1:{config.BACKEND_PORT}"


@pytest.fixture
def data_dir(tmp_path, monkeypatch) -> Path:
    path = tmp_path / "data"
    monkeypatch.setenv("FORMCRAFT_DATA_DIR", str(path))
    path.mkdir(parents=True, exist_ok=True)
    return path


@pytest.fixture
def window_headers() -> dict:
    from app.core import config, window_key

    return {"Origin": config.window_origins()[0], window_key.HEADER: window_key.KEY}


@pytest.fixture
def client(data_dir, window_headers):
    from fastapi.testclient import TestClient

    from app.main import app

    return TestClient(app, base_url=_base_url(), headers=window_headers, client=LOOPBACK_PEER)


@pytest.fixture
def anon_client(data_dir):
    from fastapi.testclient import TestClient

    from app.main import app

    return TestClient(app, base_url=_base_url(), client=LOOPBACK_PEER)


@pytest.fixture
def foreign_client(data_dir):
    from fastapi.testclient import TestClient

    from app.main import app

    return TestClient(app, base_url=_base_url(), headers={"Origin": FOREIGN_ORIGIN}, client=LOOPBACK_PEER)
