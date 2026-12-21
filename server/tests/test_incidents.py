import io

from tests.conftest import auth

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def report(client, headers, **overrides):
    payload = {"category": "fire", "description": "Kitchen fire near the market", "latitude": 9.65, "longitude": 123.4}
    payload.update(overrides)
    return client.post("/api/incidents", headers=headers, json=payload)


def test_outpost_creates_incident(client, outpost_a):
    r = report(client, outpost_a["headers"])
    assert r.status_code == 201
    body = r.json()
    assert body["status"] == "pending"
    assert body["category"] == "fire"
    assert body["reference"].startswith("DOS-")
    assert body["outpost"]["code"] == "OPA"
    assert body["created_at"].endswith("Z") or "+00:00" in body["created_at"]


def test_invalid_category_rejected(client, outpost_a):
    assert report(client, outpost_a["headers"], category="zombies").status_code == 422
    assert report(client, outpost_a["headers"], latitude=999).status_code == 422


def test_requires_login(client):
    assert client.post("/api/incidents", json={"category": "fire"}).status_code == 401


def test_outposts_only_see_their_own(client, outpost_a, outpost_b, dispatcher):
    a = report(client, outpost_a["headers"]).json()
    report(client, outpost_b["headers"], category="medical")

    assert client.get("/api/incidents", headers=outpost_a["headers"]).json()["total"] == 1
    assert client.get("/api/incidents", headers=dispatcher).json()["total"] == 2
    assert client.get(f"/api/incidents/{a['id']}", headers=outpost_b["headers"]).status_code == 404
    assert client.get(f"/api/incidents/{a['id']}", headers=dispatcher).status_code == 200


def test_status_workflow(client, outpost_a, dispatcher, admin):
    inc = report(client, outpost_a["headers"]).json()
    url = f"/api/incidents/{inc['id']}/status"

    # outposts cannot change status
    assert client.patch(url, headers=outpost_a["headers"], json={"status": "responding"}).status_code == 403

    r = client.patch(url, headers=dispatcher, json={"status": "responding"})
    assert r.status_code == 200 and r.json()["responder"]["username"] == "dispatch"
    assert client.patch(url, headers=dispatcher, json={"status": "responding"}).status_code == 409

    r = client.patch(url, headers=dispatcher, json={"status": "resolved", "note": "Fire put out"})
    assert r.status_code == 200 and r.json()["resolved_at"] and r.json()["resolution_note"] == "Fire put out"

    # a dispatcher cannot reopen, an admin can
    assert client.patch(url, headers=dispatcher, json={"status": "pending"}).status_code == 409
    assert client.patch(url, headers=admin, json={"status": "responding"}).status_code == 200


def test_search_and_filters(client, outpost_a, outpost_b, dispatcher):
    report(client, outpost_a["headers"], category="fire", description="Grass fire at the hill")
    report(client, outpost_b["headers"], category="accident", description="Motorcycle crash", location_text="Highway junction")
    done = report(client, outpost_a["headers"], category="medical", description="Chest pain").json()
    client.patch(f"/api/incidents/{done['id']}/status", headers=dispatcher, json={"status": "resolved"})

    def count(**params):
        return client.get("/api/incidents", headers=dispatcher, params=params).json()["total"]

    assert count() == 3
    assert count(status="resolved") == 1
    assert count(category="accident") == 1
    assert count(q="motorcycle") == 1
    assert count(q="junction") == 1
    assert count(q="Outpost B") == 1
    assert count(outpost_id=outpost_a["id"]) == 2
    assert count(date_from="2000-01-01", date_to="2999-01-01") == 3
    assert count(date_to="2000-01-01") == 0

    page = client.get("/api/incidents", headers=dispatcher, params={"limit": 2}).json()
    assert page["total"] == 3 and len(page["items"]) == 2


def test_notes_and_activity_log(client, outpost_a, dispatcher):
    inc = report(client, outpost_a["headers"]).json()
    base = f"/api/incidents/{inc['id']}"
    assert client.post(f"{base}/notes", headers=outpost_a["headers"], json={"note": "Smoke is spreading"}).status_code == 201
    client.patch(f"{base}/status", headers=dispatcher, json={"status": "responding"})
    logs = client.get(f"{base}/logs", headers=dispatcher).json()
    assert [entry["action"] for entry in logs] == ["created", "note", "status_change"]
    assert logs[1]["user"]["username"] == "opa"


def test_photo_upload_and_download(client, outpost_a, outpost_b, dispatcher):
    inc = report(client, outpost_a["headers"]).json()
    base = f"/api/incidents/{inc['id']}"

    r = client.post(f"{base}/photos", headers=outpost_a["headers"], files={"file": ("scene.png", io.BytesIO(PNG), "image/png")})
    assert r.status_code == 201
    photo_id = r.json()["id"]

    got = client.get(f"{base}/photos/{photo_id}", headers=dispatcher)
    assert got.status_code == 200 and got.content == PNG
    assert client.get(f"{base}/photos/{photo_id}", headers=outpost_b["headers"]).status_code == 404
    assert client.get(f"{base}/photos/{photo_id}").status_code == 401
    assert len(client.get(base, headers=dispatcher).json()["photos"]) == 1


def test_photo_rejects_non_images(client, outpost_a):
    inc = report(client, outpost_a["headers"]).json()
    r = client.post(
        f"/api/incidents/{inc['id']}/photos",
        headers=outpost_a["headers"],
        files={"file": ("evil.png", io.BytesIO(b"<script>alert(1)</script>"), "image/png")},
    )
    assert r.status_code == 415


def test_outposts_endpoints(client, admin, dispatcher, outpost_a):
    r = client.post("/api/outposts", headers=admin, json={"code": "op9", "name": "Outpost 9"})
    assert r.status_code == 201 and r.json()["code"] == "OP9"
    assert client.post("/api/outposts", headers=admin, json={"code": "OP9", "name": "dup"}).status_code == 409
    assert client.post("/api/outposts", headers=dispatcher, json={"code": "OPX", "name": "x"}).status_code == 403
    assert len(client.get("/api/outposts", headers=dispatcher).json()) == 2

    hb = client.post("/api/outposts/heartbeat", headers=outpost_a["headers"], json={"latitude": 9.6, "longitude": 123.4})
    assert hb.status_code == 200 and hb.json()["online"] is True
    assert client.post("/api/outposts/heartbeat", headers=dispatcher).status_code == 403
