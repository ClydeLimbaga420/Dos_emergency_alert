import os
import shutil
import tempfile
from pathlib import Path

# Isolated settings for tests (must be set before the app is imported)
_tmp = Path(tempfile.mkdtemp(prefix="dos_test_"))
os.environ["DATABASE_URL"] = f"sqlite:///{(_tmp / 'test.db').as_posix()}"
os.environ["UPLOAD_DIR"] = (_tmp / "uploads").as_posix()
os.environ["SECRET_KEY"] = "test-secret-key-test-secret-key-0123456789"
os.environ["ENVIRONMENT"] = "development"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

PASSWORD = "Passw0rd!test"


@pytest.fixture(autouse=True)
def fresh_state():
    import app.models  # noqa: F401
    from app.database import Base, engine
    from app.routers.auth import reset_lockouts

    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    shutil.rmtree(os.environ["UPLOAD_DIR"], ignore_errors=True)
    reset_lockouts()
    yield


@pytest.fixture()
def client():
    from app.main import app

    with TestClient(app) as c:
        yield c


def make_user(username, role, outpost_id=None, password=PASSWORD, active=True):
    from app.database import SessionLocal
    from app.models import User
    from app.security import hash_password

    with SessionLocal() as db:
        user = User(
            username=username,
            full_name=username.title(),
            password_hash=hash_password(password),
            role=role,
            outpost_id=outpost_id,
            is_active=active,
        )
        db.add(user)
        db.commit()
        return user.id


def make_outpost(code, name=None):
    from app.database import SessionLocal
    from app.models import Outpost

    with SessionLocal() as db:
        outpost = Outpost(code=code, name=name or f"Outpost {code}")
        db.add(outpost)
        db.commit()
        return outpost.id


def login(client, username, password=PASSWORD):
    r = client.post("/api/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def auth(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def admin(client):
    make_user("admin", "admin")
    return auth(login(client, "admin"))


@pytest.fixture()
def dispatcher(client):
    make_user("dispatch", "dispatcher")
    return auth(login(client, "dispatch"))


@pytest.fixture()
def outpost_a(client):
    oid = make_outpost("OPA", "Outpost A")
    make_user("opa", "outpost", oid)
    return {"id": oid, "headers": auth(login(client, "opa"))}


@pytest.fixture()
def outpost_b(client):
    oid = make_outpost("OPB", "Outpost B")
    make_user("opb", "outpost", oid)
    return {"id": oid, "headers": auth(login(client, "opb"))}
