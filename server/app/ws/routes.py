import json

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from app.database import SessionLocal
from app.models import Outpost
from app.security import user_from_token
from app.ws.manager import STAFF_ROLES, manager

router = APIRouter()
MAX_MESSAGE_BYTES = 64 * 1024


async def _handle_signal(ws: WebSocket, me: dict, message: dict) -> None:
    """Relay WebRTC call signaling. Outposts may only signal staff; displays may not signal."""
    data = message.get("data")
    target = message.get("to")
    kind = data.get("type") if isinstance(data, dict) else None
    if me["role"] == "display" or not isinstance(data, dict):
        await ws.send_json({"type": "signal_error", "reason": "not_allowed", "data_type": kind})
        return

    event = {
        "type": "signal",
        "from": {
            "user_id": me["user_id"],
            "role": me["role"],
            "name": me["name"],
            "label": me["label"],
            "outpost_id": me["outpost_id"],
        },
        "data": data,
    }

    sent = 0
    if target == "staff":
        sent = await manager.send_to_staff(event, exclude_user_id=me["user_id"])
    elif isinstance(target, dict) and isinstance(target.get("user_id"), int):
        target_role = manager.role_of(target["user_id"])
        if target_role == "display" or (me["role"] == "outpost" and target_role not in STAFF_ROLES):
            await ws.send_json({"type": "signal_error", "reason": "not_allowed", "data_type": kind})
            return
        sent = await manager.send_to_user(target["user_id"], event)
    elif isinstance(target, dict) and isinstance(target.get("outpost_id"), int) and me["role"] in STAFF_ROLES:
        sent = await manager.send_to_outpost(target["outpost_id"], event)
    else:
        await ws.send_json({"type": "signal_error", "reason": "not_allowed", "data_type": kind})
        return

    if sent == 0:
        await ws.send_json({"type": "signal_error", "reason": "offline", "data_type": kind, "call_id": data.get("call_id")})


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str = Query(default="")):
    await websocket.accept()
    with SessionLocal() as db:
        user = user_from_token(db, token)
        me = None
        if user:
            label = user.full_name
            if user.role == "outpost" and user.outpost_id:
                outpost = db.get(Outpost, user.outpost_id)
                label = outpost.name if outpost else user.full_name
            me = {
                "user_id": user.id,
                "role": user.role,
                "outpost_id": user.outpost_id,
                "name": user.full_name,
                "label": label,
            }
    if me is None:
        await websocket.close(code=4401)
        return

    manager.add(websocket, me["user_id"], me["role"], me["outpost_id"], me["name"], me["label"])
    try:
        await websocket.send_json({"type": "connected", "role": me["role"], "user_id": me["user_id"]})
        while True:
            raw = await websocket.receive_text()
            if raw == "ping":
                await websocket.send_json({"type": "pong"})
                continue
            if len(raw) > MAX_MESSAGE_BYTES:
                continue
            try:
                message = json.loads(raw)
            except ValueError:
                continue
            if isinstance(message, dict) and message.get("type") == "signal":
                await _handle_signal(websocket, me, message)
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(websocket)
