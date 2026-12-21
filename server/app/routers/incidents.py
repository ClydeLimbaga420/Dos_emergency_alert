import uuid
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.audit import audit
from app.config import settings
from app.database import get_db
from app.models import Incident, IncidentLog, IncidentPhoto, Outpost, User, utcnow
from app.schemas import (
    Category,
    IncidentCreate,
    IncidentList,
    IncidentLogOut,
    IncidentOut,
    NoteCreate,
    PhotoOut,
    Status,
    StatusUpdate,
)
from app.security import get_current_user, require_roles
from app.ws.manager import publish

router = APIRouter(prefix="/api/incidents", tags=["incidents"])

MANILA = timezone(timedelta(hours=8))
STAFF = ("admin", "dispatcher")

# Allowed status changes. Only an admin may reopen a resolved incident.
TRANSITIONS = {
    "pending": {"responding", "resolved"},
    "responding": {"pending", "resolved"},
    "resolved": set(),
}


def _load_options():
    return (
        selectinload(Incident.outpost),
        selectinload(Incident.reported_by),
        selectinload(Incident.responder),
        selectinload(Incident.photos),
    )


def _out(incident: Incident) -> IncidentOut:
    return IncidentOut.model_validate(incident)


def _get_incident(db: Session, user: User, incident_id: int) -> Incident:
    incident = db.scalar(select(Incident).options(*_load_options()).where(Incident.id == incident_id))
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found")
    if user.role == "outpost" and incident.outpost_id != user.outpost_id:
        raise HTTPException(status_code=404, detail="Incident not found")  # do not reveal it exists
    return incident


def _log(db: Session, incident: Incident, user: User | None, action: str, detail: str | None = None) -> None:
    db.add(IncidentLog(incident_id=incident.id, user_id=user.id if user else None, action=action, detail=detail))


def _event(kind: str, incident: Incident) -> dict:
    return {"type": kind, "incident": jsonable_encoder(_out(incident))}


@router.post("", response_model=IncidentOut, status_code=201)
def create_incident(
    body: IncidentCreate,
    request: Request,
    user: User = Depends(require_roles("admin", "dispatcher", "outpost")),
    db: Session = Depends(get_db),
):
    if user.role == "outpost":
        if user.outpost_id is None:
            raise HTTPException(status_code=400, detail="Account is not linked to an outpost")
        outpost_id = user.outpost_id
    else:
        outpost_id = body.outpost_id
        if outpost_id is not None and db.get(Outpost, outpost_id) is None:
            raise HTTPException(status_code=422, detail="Unknown outpost_id")

    incident = Incident(
        category=body.category,
        status="pending",
        description=body.description,
        latitude=body.latitude,
        longitude=body.longitude,
        location_text=body.location_text,
        outpost_id=outpost_id,
        reported_by_id=user.id,
    )
    db.add(incident)
    db.flush()
    incident.reference = f"DOS-{datetime.now(MANILA):%Y%m%d}-{incident.id:05d}"
    _log(db, incident, user, "created", f"{body.category} reported")
    audit(db, "incident_created", user=user, target=incident.reference, detail=body.category, request=request)

    if outpost_id is not None:
        outpost = db.get(Outpost, outpost_id)
        outpost.last_seen = utcnow()
    db.commit()

    incident = _get_incident(db, user, incident.id) if user.role != "outpost" else db.scalar(
        select(Incident).options(*_load_options()).where(Incident.id == incident.id)
    )
    publish(_event("new_incident", incident), incident.outpost_id)
    return _out(incident)


@router.get("", response_model=IncidentList)
def list_incidents(
    status: Status | None = None,
    category: Category | None = None,
    outpost_id: int | None = None,
    q: str | None = Query(default=None, max_length=100),
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conditions = []
    if user.role == "outpost":
        conditions.append(Incident.outpost_id == user.outpost_id)
    elif outpost_id is not None:
        conditions.append(Incident.outpost_id == outpost_id)
    if status:
        conditions.append(Incident.status == status)
    if category:
        conditions.append(Incident.category == category)
    if date_from:
        start = datetime.combine(date_from, time.min, tzinfo=MANILA).astimezone(timezone.utc)
        conditions.append(Incident.created_at >= start)
    if date_to:
        end = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=MANILA).astimezone(timezone.utc)
        conditions.append(Incident.created_at < end)
    if q:
        like = f"%{q.strip()}%"
        conditions.append(
            or_(
                Incident.reference.ilike(like),
                Incident.description.ilike(like),
                Incident.location_text.ilike(like),
                Outpost.name.ilike(like),
                Outpost.code.ilike(like),
            )
        )

    base = select(Incident).outerjoin(Outpost, Incident.outpost_id == Outpost.id).where(*conditions)
    total = db.scalar(select(func.count()).select_from(base.subquery()))
    rows = db.scalars(
        base.options(*_load_options()).order_by(Incident.created_at.desc(), Incident.id.desc()).limit(limit).offset(offset)
    ).all()
    return IncidentList(total=total or 0, items=[_out(r) for r in rows])


@router.get("/{incident_id}", response_model=IncidentOut)
def get_incident(incident_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _out(_get_incident(db, user, incident_id))


@router.patch("/{incident_id}/status", response_model=IncidentOut)
def update_status(
    incident_id: int,
    body: StatusUpdate,
    request: Request,
    user: User = Depends(require_roles(*STAFF)),
    db: Session = Depends(get_db),
):
    incident = _get_incident(db, user, incident_id)
    old, new = incident.status, body.status
    if old == new:
        raise HTTPException(status_code=409, detail=f"Incident is already {old}")
    reopening = old == "resolved" and new in ("pending", "responding") and user.role == "admin"
    if new not in TRANSITIONS[old] and not reopening:
        raise HTTPException(status_code=409, detail=f"Cannot change status from {old} to {new}")

    incident.status = new
    incident.updated_at = utcnow()
    if new == "responding":
        incident.responder_id = user.id
    if new == "resolved":
        incident.resolved_at = utcnow()
        incident.resolution_note = body.note
    elif reopening:
        incident.resolved_at = None
    detail = f"{old} -> {new}" + (f": {body.note}" if body.note else "")
    _log(db, incident, user, "status_change", detail)
    audit(db, "incident_status", user=user, target=incident.reference, detail=f"{old} -> {new}", request=request)
    db.commit()

    incident = _get_incident(db, user, incident_id)
    publish(_event("incident_updated", incident), incident.outpost_id)
    return _out(incident)


@router.post("/{incident_id}/notes", response_model=IncidentLogOut, status_code=201)
def add_note(
    incident_id: int,
    body: NoteCreate,
    request: Request,
    user: User = Depends(require_roles("admin", "dispatcher", "outpost")),
    db: Session = Depends(get_db),
):
    incident = _get_incident(db, user, incident_id)
    incident.updated_at = utcnow()
    entry = IncidentLog(incident_id=incident.id, user_id=user.id, action="note", detail=body.note)
    db.add(entry)
    audit(db, "incident_note", user=user, target=incident.reference, request=request)
    db.commit()
    db.refresh(entry)
    publish(
        {"type": "incident_note", "incident_id": incident.id, "reference": incident.reference,
         "note": body.note, "by": user.full_name},
        incident.outpost_id,
    )
    return IncidentLogOut.model_validate(entry)


@router.get("/{incident_id}/logs", response_model=list[IncidentLogOut])
def incident_logs(incident_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    incident = _get_incident(db, user, incident_id)
    logs = db.scalars(
        select(IncidentLog).options(selectinload(IncidentLog.user)).where(IncidentLog.incident_id == incident.id).order_by(IncidentLog.id)
    ).all()
    return [IncidentLogOut.model_validate(entry) for entry in logs]


# ---------------- photos ----------------
def _sniff_image(data: bytes) -> tuple[str, str] | None:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", ".jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", ".png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp", ".webp"
    return None


def _photo_dir(incident_id: int) -> Path:
    return Path(settings.upload_dir) / "incidents" / str(incident_id)


@router.post("/{incident_id}/photos", response_model=PhotoOut, status_code=201)
def upload_photo(
    incident_id: int,
    request: Request,
    file: UploadFile = File(...),
    user: User = Depends(require_roles("admin", "dispatcher", "outpost")),
    db: Session = Depends(get_db),
):
    incident = _get_incident(db, user, incident_id)
    if incident.status == "resolved":
        raise HTTPException(status_code=409, detail="Incident is resolved")
    if len(incident.photos) >= settings.max_photos_per_incident:
        raise HTTPException(status_code=409, detail="Photo limit reached for this incident")

    max_bytes = settings.max_upload_mb * 1024 * 1024
    data = file.file.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise HTTPException(status_code=413, detail=f"Photo is larger than {settings.max_upload_mb} MB")
    kind = _sniff_image(data)
    if kind is None:
        raise HTTPException(status_code=415, detail="Only JPEG, PNG or WebP images are accepted")
    content_type, ext = kind

    stored_name = uuid.uuid4().hex + ext
    folder = _photo_dir(incident.id)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / stored_name).write_bytes(data)

    original = (file.filename or "photo")[:200]
    photo = IncidentPhoto(
        incident_id=incident.id,
        stored_name=stored_name,
        original_name=original,
        content_type=content_type,
        size=len(data),
        uploaded_by_id=user.id,
    )
    db.add(photo)
    incident.updated_at = utcnow()
    _log(db, incident, user, "photo_added", original)
    audit(db, "incident_photo", user=user, target=incident.reference, request=request)
    db.commit()
    db.refresh(photo)

    incident = _get_incident(db, user, incident_id)
    publish(_event("incident_updated", incident), incident.outpost_id)
    return PhotoOut.model_validate(photo)


@router.get("/{incident_id}/photos/{photo_id}")
def get_photo(incident_id: int, photo_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    incident = _get_incident(db, user, incident_id)
    photo = db.get(IncidentPhoto, photo_id)
    if photo is None or photo.incident_id != incident.id:
        raise HTTPException(status_code=404, detail="Photo not found")
    path = _photo_dir(incident.id) / photo.stored_name
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Photo file is missing")
    return FileResponse(path, media_type=photo.content_type)
