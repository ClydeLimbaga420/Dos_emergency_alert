from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Role = Literal["admin", "dispatcher", "outpost", "display"]
Category = Literal["accident", "fire", "medical", "crime", "other"]
Status = Literal["pending", "responding", "resolved"]

USERNAME_PATTERN = r"^[A-Za-z0-9_.-]+$"


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---- auth / users ----
class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=1, max_length=200)


class UserBrief(ORM):
    id: int
    username: str
    full_name: str


class UserOut(ORM):
    id: int
    username: str
    full_name: str
    role: Role
    outpost_id: int | None
    is_active: bool
    created_at: datetime
    last_login: datetime | None


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=50, pattern=USERNAME_PATTERN)
    password: str = Field(min_length=8, max_length=72)
    full_name: str = Field(min_length=1, max_length=120)
    role: Role
    outpost_id: int | None = None


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=120)
    password: str | None = Field(default=None, min_length=8, max_length=72)
    role: Role | None = None
    outpost_id: int | None = None
    is_active: bool | None = None


# ---- outposts ----
class OutpostBrief(ORM):
    id: int
    code: str
    name: str


class OutpostCreate(BaseModel):
    code: str = Field(min_length=2, max_length=32, pattern=USERNAME_PATTERN)
    name: str = Field(min_length=1, max_length=120)
    area: str | None = Field(default=None, max_length=160)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)


class OutpostUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    area: str | None = Field(default=None, max_length=160)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    is_active: bool | None = None


class OutpostOut(ORM):
    id: int
    code: str
    name: str
    area: str | None
    latitude: float | None
    longitude: float | None
    is_active: bool
    last_seen: datetime | None
    online: bool = False


class Heartbeat(BaseModel):
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)


# ---- incidents ----
class IncidentCreate(BaseModel):
    category: Category
    description: str = Field(default="", max_length=2000)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    location_text: str | None = Field(default=None, max_length=200)
    outpost_id: int | None = None  # only used by admin/dispatcher


class StatusUpdate(BaseModel):
    status: Status
    note: str | None = Field(default=None, max_length=1000)


class NoteCreate(BaseModel):
    note: str = Field(min_length=1, max_length=1000)


class PhotoOut(ORM):
    id: int
    original_name: str
    content_type: str
    size: int
    uploaded_at: datetime


class IncidentOut(ORM):
    id: int
    reference: str | None
    category: Category
    status: Status
    description: str
    latitude: float | None
    longitude: float | None
    location_text: str | None
    outpost: OutpostBrief | None
    reported_by: UserBrief | None
    responder: UserBrief | None
    created_at: datetime
    updated_at: datetime
    resolved_at: datetime | None
    resolution_note: str | None
    photos: list[PhotoOut]


class IncidentList(BaseModel):
    total: int
    items: list[IncidentOut]


class IncidentLogOut(ORM):
    id: int
    action: str
    detail: str | None
    created_at: datetime
    user: UserBrief | None


class AuditOut(ORM):
    id: int
    created_at: datetime
    user_id: int | None
    username: str | None
    action: str
    target: str | None
    detail: str | None
    ip: str | None
