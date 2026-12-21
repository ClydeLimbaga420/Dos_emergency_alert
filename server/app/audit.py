from fastapi import Request
from sqlalchemy.orm import Session

from app.models import AuditLog, User


def client_ip(request: Request | None) -> str | None:
    if request is None or request.client is None:
        return None
    return request.client.host


def audit(
    db: Session,
    action: str,
    *,
    user: User | None = None,
    username: str | None = None,
    target: str | None = None,
    detail: str | None = None,
    request: Request | None = None,
) -> None:
    """Add an audit entry. The caller is responsible for db.commit()."""
    db.add(
        AuditLog(
            user_id=user.id if user else None,
            username=user.username if user else username,
            action=action,
            target=target,
            detail=detail,
            ip=client_ip(request),
        )
    )
