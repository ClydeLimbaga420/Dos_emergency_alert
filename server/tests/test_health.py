from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_home_page():
    r = client.get("/", follow_redirects=False)
    assert r.status_code == 307
    assert r.headers["location"] == "/dashboard/"


def test_map_config():
    r = client.get("/api/map-config")
    assert r.status_code == 200
    j = r.json()
    assert abs(j["lat"] - 9.654527) < 1e-6
    assert abs(j["lng"] - 123.324693) < 1e-6
    assert j["radius_km"] > 0
    assert isinstance(j["areas"], list) and len(j["areas"]) >= 1
    assert j["areas"][0]["name"]
    assert "lat" in j["areas"][0] and "lng" in j["areas"][0]
