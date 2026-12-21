from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import audit
from app.database import get_db
from app.models import Outpost, User
from app.schemas import UserCreate, UserOut, UserUpdate
from app.security import hash_password, require_roles

router = APIRouter(prefix="/api/users", tags=["users"])
admin_only = require_roles("admin")


def _check_outpost(db: Session, role: str, outpost_id: int | None) -> int | None:
    if role == "outpost":
        if outpost_id is None or db.get(Outpost, outpost_id) is None:
            raise HTTPException(status_code=422, detail="Outpost accounts need a valid outpost_id")
        return outpost_id
    return None


@router.post("", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, request: Request, admin: User = Depends(admin_only), db: Session = Depends(get_db)):
    outpost_id = _check_outpost(db, body.role, body.outpost_id)
    user = User(
        username=body.username.lower(),
        full_name=body.full_name,
        password_hash=hash_password(body.password),
        role=body.role,
        outpost_id=outpost_id,
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Username already exists")
    audit(db, "user_created", user=admin, target=f"user:{user.id}", detail=f"{user.username} ({user.role})", request=request)
    db.commit()
    db.refresh(user)
    return user


@router.get("", response_model=list[UserOut])
def list_users(admin: User = Depends(admin_only), db: Session = Depends(get_db)):
    return db.scalars(select(User).order_by(User.id)).all()


@router.patch("/{user_id}", response_model=UserOut)
def update_user(user_id: int, body: UserUpdate, request: Request, admin: User = Depends(admin_only), db: Session = Depends(get_db)):
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")

    changes = []
    if body.is_active is False and user.id == admin.id:
        raise HTTPException(status_code=409, detail="You cannot deactivate your own account")
    if body.role is not None and user.id == admin.id and body.role != "admin":
        raise HTTPException(status_code=409, detail="You cannot remove your own admin role")

    new_role = body.role or user.role
    if body.role is not None or body.outpost_id is not None:
        user.outpost_id = _check_outpost(db, new_role, body.outpost_id if body.outpost_id is not None else user.outpost_id)
        user.role = new_role
        changes.append("role/outpost")
    if body.full_name is not None:
        user.full_name = body.full_name
        changes.append("name")
    if body.password is not None:
        user.password_hash = hash_password(body.password)
        changes.append("password")
    if body.is_active is not None:
        user.is_active = body.is_active
        changes.append("active=" + str(body.is_active))

    audit(db, "user_updated", user=admin, target=f"user:{user.id}", detail=", ".join(changes), request=request)
    db.commit()
    db.refresh(user)
    return user
