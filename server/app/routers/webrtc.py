from fastapi import APIRouter, Depends

from app.config import settings
from app.models import User
from app.security import get_current_user

router = APIRouter(prefix="/api/webrtc", tags=["webrtc"])


@router.get("/config")
def webrtc_config(user: User = Depends(get_current_user)):
    """ICE servers for calls. Empty on a LAN/VPN (direct connection works without them)."""
    servers = []
    stun = [u.strip() for u in settings.stun_urls.split(",") if u.strip()]
    if stun:
        servers.append({"urls": stun})
    if settings.turn_url:
        servers.append(
            {"urls": [settings.turn_url], "username": settings.turn_username, "credential": settings.turn_password}
        )
    return {"iceServers": servers}
