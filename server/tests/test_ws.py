import pytest
from starlette.websockets import WebSocketDisconnect

from tests.conftest import make_outpost, make_user, login


def test_dispatcher_receives_new_incident_alert(client, dispatcher, outpost_a):
    token = dispatcher["Authorization"].split()[1]
    with client.websocket_connect(f"/ws?token={token}") as ws:
        assert ws.receive_json()["type"] == "connected"
        r = client.post("/api/incidents", headers=outpost_a["headers"], json={"category": "medical", "description": "Heart attack"})
        assert r.status_code == 201
        event = ws.receive_json()
        assert event["type"] == "new_incident"
        assert event["incident"]["category"] == "medical"
        assert event["incident"]["outpost"]["code"] == "OPA"

        client.patch(f"/api/incidents/{r.json()['id']}/status", headers=dispatcher, json={"status": "responding"})
        update = ws.receive_json()
        assert update["type"] == "incident_updated" and update["incident"]["status"] == "responding"


def test_outpost_receives_updates_for_its_own_incident(client, dispatcher, outpost_a):
    token = outpost_a["headers"]["Authorization"].split()[1]
    inc = client.post("/api/incidents", headers=outpost_a["headers"], json={"category": "fire"}).json()
    with client.websocket_connect(f"/ws?token={token}") as ws:
        assert ws.receive_json()["type"] == "connected"
        client.patch(f"/api/incidents/{inc['id']}/status", headers=dispatcher, json={"status": "responding"})
        assert ws.receive_json()["incident"]["status"] == "responding"


def test_ws_rejects_bad_token(client):
    with client.websocket_connect("/ws?token=garbage") as ws:
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
        assert exc.value.code == 4401
