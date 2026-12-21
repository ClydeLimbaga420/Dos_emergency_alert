from tests.conftest import PASSWORD, auth, login, make_user


def test_login_success_and_me(client):
    make_user("admin", "admin")
    r = client.post("/api/auth/login", json={"username": "Admin", "password": PASSWORD})
    assert r.status_code == 200
    body = r.json()
    assert body["user"]["role"] == "admin"
    me = client.get("/api/auth/me", headers=auth(body["access_token"]))
    assert me.status_code == 200 and me.json()["username"] == "admin"


def test_wrong_password_and_unknown_user(client):
    make_user("admin", "admin")
    assert client.post("/api/auth/login", json={"username": "admin", "password": "nope"}).status_code == 401
    assert client.post("/api/auth/login", json={"username": "ghost", "password": "nope"}).status_code == 401


def test_requires_token(client):
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers=auth("garbage")).status_code == 401


def test_lockout_after_repeated_failures(client):
    make_user("admin", "admin")
    for _ in range(5):
        assert client.post("/api/auth/login", json={"username": "admin", "password": "bad"}).status_code == 401
    # even the right password is blocked while locked
    r = client.post("/api/auth/login", json={"username": "admin", "password": PASSWORD})
    assert r.status_code == 429


def test_disabled_user_cannot_login(client):
    make_user("old", "dispatcher", active=False)
    assert client.post("/api/auth/login", json={"username": "old", "password": PASSWORD}).status_code == 401


def test_admin_manages_users_and_roles_enforced(client, admin, outpost_a):
    r = client.post(
        "/api/users",
        headers=admin,
        json={"username": "New.Dispatcher", "password": "longenough1", "full_name": "New D", "role": "dispatcher"},
    )
    assert r.status_code == 201 and r.json()["username"] == "new.dispatcher"

    # duplicate
    dup = client.post("/api/users", headers=admin, json={"username": "new.dispatcher", "password": "longenough1", "full_name": "x", "role": "dispatcher"})
    assert dup.status_code == 409
    # short password
    short = client.post("/api/users", headers=admin, json={"username": "abc", "password": "short", "full_name": "x", "role": "dispatcher"})
    assert short.status_code == 422
    # outpost account without outpost
    bad = client.post("/api/users", headers=admin, json={"username": "abc", "password": "longenough1", "full_name": "x", "role": "outpost"})
    assert bad.status_code == 422

    # an outpost account may not manage users
    assert client.get("/api/users", headers=outpost_a["headers"]).status_code == 403

    # the new account can log in; after deactivation it cannot
    uid = r.json()["id"]
    login(client, "new.dispatcher", "longenough1")
    assert client.patch(f"/api/users/{uid}", headers=admin, json={"is_active": False}).status_code == 200
    assert client.post("/api/auth/login", json={"username": "new.dispatcher", "password": "longenough1"}).status_code == 401


def test_admin_cannot_lock_self_out(client, admin):
    me = client.get("/api/auth/me", headers=admin).json()
    assert client.patch(f"/api/users/{me['id']}", headers=admin, json={"is_active": False}).status_code == 409
    assert client.patch(f"/api/users/{me['id']}", headers=admin, json={"role": "dispatcher"}).status_code == 409


def test_audit_log(client, admin, dispatcher):
    client.post("/api/auth/login", json={"username": "admin", "password": "wrong"})
    r = client.get("/api/audit", headers=admin)
    assert r.status_code == 200
    actions = {e["action"] for e in r.json()}
    assert {"login", "login_failed"} <= actions
    assert client.get("/api/audit", headers=dispatcher).status_code == 403
