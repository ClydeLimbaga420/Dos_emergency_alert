import time
from types import SimpleNamespace

from fastapi.testclient import TestClient

import app.tiles as tiles
from app.main import app

client = TestClient(app)
PNG = tiles.PNG_MAGIC + b"\x00" * 32


def test_tile_rejects_invalid_coordinates():
    assert client.get("/tiles/0/1/0.png").status_code == 404
    assert client.get("/tiles/-1/0/0.png").status_code == 404
    assert client.get("/tiles/20/0/0.png").status_code == 404


def test_tile_uses_compliant_headers_and_cache(monkeypatch):
    calls = []

    class FakeClient:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def get(self, url, headers=None):
            calls.append((url, headers))
            return SimpleNamespace(status_code=200, content=PNG)

    monkeypatch.setattr(tiles.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(tiles, "_blocked_until", 0.0)

    r = client.get("/tiles/10/500/500.png", headers={"host": "dos.local:8000"})
    assert r.status_code == 200
    assert r.content == PNG
    assert r.headers["x-dos-tile"] == "live"
    assert len(calls) == 1
    url, headers = calls[0]
    assert url == "https://tile.openstreetmap.org/10/500/500.png"
    assert "DOS-EMERGENCY" in headers["User-Agent"]
    assert headers["Referer"] == "http://dos.local:8000/dashboard/"

    # second request is served from disk cache, with no upstream call
    r2 = client.get("/tiles/10/500/500.png")
    assert r2.status_code == 200
    assert r2.headers["x-dos-tile"] == "cache"
    assert len(calls) == 1


def test_tile_upstream_refusal_pauses_requests(monkeypatch):
    class FakeClient:
        def __init__(self, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            pass

        async def get(self, url, headers=None):
            return SimpleNamespace(status_code=403, content=b"app is not following the tile usage policy")

    monkeypatch.setattr(tiles.httpx, "AsyncClient", FakeClient)
    monkeypatch.setattr(tiles, "_blocked_until", 0.0)
    assert client.get("/tiles/12/100/100.png").status_code == 503
    assert tiles._blocked_until > time.time()
