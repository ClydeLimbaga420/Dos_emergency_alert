from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.audit import audit
from app.config import settings
from app.database import get_db
from app.models import Outpost, User
from app.schemas import Heartbeat, OutpostCreate, OutpostOut, OutpostUpdate
from app.security import require_roles

router = APIRouter(prefix="/api/outposts", tags=["outposts"])


def to_out(outpost: Outpost) -> OutpostOut:
    out = OutpostOut.model_validate(outpost)
    if outpost.last_seen is not None:
        limit = datetime.now(timezone.utc) - timedelta(seconds=settings.outpost_online_seconds)
        out.online = outpost.last_seen >= limit
    return out


@router.post("", response_model=OutpostOut, status_code=201)
def create_outpost(body: OutpostCreate, request: Request, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    outpost = Outpost(code=body.code.upper(), name=body.name, area=body.area, latitude=body.latitude, longitude=body.longitude)
    db.add(outpost)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Outpost code already exists")
    audit(db, "outpost_created", user=admin, target=f"outpost:{outpost.id}", detail=outpost.code, request=request)
    db.commit()
    db.refresh(outpost)
    return to_out(outpost)


@router.get("", response_model=list[OutpostOut])
def list_outposts(user: User = Depends(require_roles("admin", "dispatcher", "display")), db: Session = Depends(get_db)):
    return [to_out(o) for o in db.scalars(select(Outpost).order_by(Outpost.id)).all()]


@router.patch("/{outpost_id}", response_model=OutpostOut)
def update_outpost(outpost_id: int, body: OutpostUpdate, request: Request, admin: User = Depends(require_roles("admin")), db: Session = Depends(get_db)):
    outpost = db.get(Outpost, outpost_id)
    if outpost is None:
        raise HTTPException(status_code=404, detail="Outpost not found")
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(outpost, field, value)
    audit(db, "outpost_updated", user=admin, target=f"outpost:{outpost.id}", request=request)
    db.commit()
    db.refresh(outpost)
    return to_out(outpost)


@router.post("/heartbeat", response_model=OutpostOut)
def heartbeat(body: Heartbeat | None = None, user: User = Depends(require_roles("outpost")), db: Session = Depends(get_db)):
    """Outpost app calls this every ~30 s so the dashboard can show online/offline."""
    outpost = db.get(Outpost, user.outpost_id)
    if outpost is None:
        raise HTTPException(status_code=400, detail="Account is not linked to an outpost")
    outpost.last_seen = datetime.now(timezone.utc)
    if body and body.latitude is not None and body.longitude is not None:
        outpost.latitude, outpost.longitude = body.latitude, body.longitude
    db.commit()
    db.refresh(outpost)
    return to_out(outpost)
