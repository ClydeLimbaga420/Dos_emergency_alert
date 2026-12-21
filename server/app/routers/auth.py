import time
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import audit
from app.config import settings
from app.database import get_db
from app.models import User
from app.schemas import LoginIn, TokenOut, UserOut
from app.security import create_access_token, get_current_user, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])

_failures: dict[str, list[float]] = {}


def reset_lockouts() -> None:
    _failures.clear()


def _recent_failures(username: str) -> list[float]:
    window = settings.login_lockout_minutes * 60
    now = time.time()
    recent = [t for t in _failures.get(username, []) if now - t < window]
    _failures[username] = recent
    return recent


@router.post("/login", response_model=TokenOut)
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    username = body.username.strip().lower()

    if len(_recent_failures(username)) >= settings.login_max_failures:
        audit(db, "login_blocked", username=username, request=request)
        db.commit()
        raise HTTPException(
            status_code=429,
            detail=f"Too many failed attempts. Try again in {settings.login_lockout_minutes} minutes.",
        )

    user = db.scalar(select(User).where(User.username == username))
    if user is None or not user.is_active or not verify_password(body.password, user.password_hash):
        _failures.setdefault(username, []).append(time.time())
        audit(db, "login_failed", username=username, request=request)
        db.commit()
        raise HTTPException(status_code=401, detail="Incorrect username or password")

    _failures.pop(username, None)
    user.last_login = datetime.now(timezone.utc)
    audit(db, "login", user=user, request=request)
    db.commit()
    db.refresh(user)
    return TokenOut(access_token=create_access_token(user), user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user
