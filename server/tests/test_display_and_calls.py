import pytest
from starlette.websockets import WebSocketDisconnect

from tests.conftest import auth, login, make_outpost, make_user


def token_of(headers):
    return headers["Authorization"].split()[1]


@pytest.fixture()
def tv(client):
    make_user("tv", "display")
    return auth(login(client, "tv"))


def test_display_role_is_read_only(client, tv, outpost_a, dispatcher):
    inc = client.post("/api/incidents", headers=outpost_a["headers"], json={"category": "fire"}).json()
    assert client.get("/api/incidents", headers=tv).json()["total"] == 1
    assert client.get("/api/outposts", headers=tv).status_code == 200
    assert client.post("/api/incidents", headers=tv, json={"category": "fire"}).status_code == 403
    assert client.post(f"/api/incidents/{inc['id']}/notes", headers=tv, json={"note": "x"}).status_code == 403
    assert client.patch(f"/api/incidents/{inc['id']}/status", headers=tv, json={"status": "responding"}).status_code == 403
    assert client.get("/api/users", headers=tv).status_code == 403


def test_display_token_lasts_longer(client, tv):
    from jose import jwt
    from app.config import settings

    claims = jwt.decode(token_of(tv), settings.secret_key, algorithms=["HS256"])
    import time
    assert claims["exp"] - time.time() > 7 * 86400


def test_display_receives_alerts(client, tv, outpost_a):
    with client.websocket_connect(f"/ws?token={token_of(tv)}") as ws:
        assert ws.receive_json()["type"] == "connected"
        client.post("/api/incidents", headers=outpost_a["headers"], json={"category": "crime"})
        assert ws.receive_json()["type"] == "new_incident"


def test_webrtc_config(client, dispatcher):
    assert client.get("/api/webrtc/config").status_code == 401
    r = client.get("/api/webrtc/config", headers=dispatcher)
    assert r.status_code == 200 and "iceServers" in r.json()


def test_call_signaling_outpost_to_staff_and_back(client, dispatcher, outpost_a):
    with client.websocket_connect(f"/ws?token={token_of(dispatcher)}") as staff, \
         client.websocket_connect(f"/ws?token={token_of(outpost_a['headers'])}") as post:
        staff_hello = staff.receive_json()
        post_hello = post.receive_json()

        # outpost rings all staff
        post.send_json({"type": "signal", "to": "staff", "data": {"type": "call_request", "call_id": "c1"}})
        ring = staff.receive_json()
        assert ring["type"] == "signal" and ring["data"]["type"] == "call_request"
        assert ring["from"]["role"] == "outpost" and ring["from"]["label"] == "Outpost A"

        # staff accepts by user id, outpost sends an offer back, staff answers
        staff.send_json({"type": "signal", "to": {"user_id": ring["from"]["user_id"]}, "data": {"type": "call_accept", "call_id": "c1"}})
        assert post.receive_json()["data"]["type"] == "call_accept"
        post.send_json({"type": "signal", "to": {"user_id": staff_hello["user_id"]}, "data": {"type": "offer", "call_id": "c1", "sdp": "x"}})
        assert staff.receive_json()["data"]["sdp"] == "x"
        staff.send_json({"type": "signal", "to": {"outpost_id": outpost_a["id"]}, "data": {"type": "answer", "call_id": "c1", "sdp": "y"}})
        assert post.receive_json()["data"]["sdp"] == "y"


def test_signaling_permissions_and_offline(client, dispatcher, outpost_a, outpost_b):
    with client.websocket_connect(f"/ws?token={token_of(outpost_a['headers'])}") as a, \
         client.websocket_connect(f"/ws?token={token_of(outpost_b['headers'])}") as b:
        a_hello, b_hello = a.receive_json(), b.receive_json()

        # outposts cannot signal each other
        a.send_json({"type": "signal", "to": {"user_id": b_hello["user_id"]}, "data": {"type": "call_request", "call_id": "z"}})
        assert a.receive_json()["reason"] == "not_allowed"
        a.send_json({"type": "signal", "to": {"outpost_id": outpost_b["id"]}, "data": {"type": "call_request", "call_id": "z"}})
        assert a.receive_json()["reason"] == "not_allowed"

        # nobody on staff is online
        a.send_json({"type": "signal", "to": "staff", "data": {"type": "call_request", "call_id": "z"}})
        err = a.receive_json()
        assert err["type"] == "signal_error" and err["reason"] == "offline"


def test_display_cannot_signal(client, tv, dispatcher):
    with client.websocket_connect(f"/ws?token={token_of(tv)}") as ws:
        ws.receive_json()
        ws.send_json({"type": "signal", "to": "staff", "data": {"type": "call_request"}})
        assert ws.receive_json()["reason"] == "not_allowed"
