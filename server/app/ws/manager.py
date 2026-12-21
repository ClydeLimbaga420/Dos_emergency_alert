import logging

import anyio
from fastapi import WebSocket

log = logging.getLogger("dos.ws")
STAFF_ROLES = ("admin", "dispatcher")  # may call and be called
VIEW_ROLES = STAFF_ROLES + ("display",)  # receive every incident event


class ConnectionManager:
    def __init__(self) -> None:
        self._conns: list[dict] = []

    @property
    def count(self) -> int:
        return len(self._conns)

    def add(self, ws: WebSocket, user_id: int, role: str, outpost_id: int | None, name: str, label: str) -> None:
        self._conns.append(
            {"ws": ws, "user_id": user_id, "role": role, "outpost_id": outpost_id, "name": name, "label": label}
        )

    def disconnect(self, ws: WebSocket) -> None:
        self._conns = [c for c in self._conns if c["ws"] is not ws]

    def role_of(self, user_id: int) -> str | None:
        for c in self._conns:
            if c["user_id"] == user_id:
                return c["role"]
        return None

    async def _send(self, selected: list[dict], event: dict) -> int:
        sent, dead = 0, []
        for c in selected:
            try:
                await c["ws"].send_json(event)
                sent += 1
            except Exception:
                dead.append(c["ws"])
        for ws in dead:
            self.disconnect(ws)
        return sent

    async def broadcast(self, event: dict, outpost_id: int | None = None) -> None:
        """Staff and displays receive every event; an outpost only its own outpost's events."""
        selected = [
            c
            for c in self._conns
            if c["role"] in VIEW_ROLES or (outpost_id is not None and c["outpost_id"] == outpost_id)
        ]
        await self._send(selected, event)

    async def send_to_user(self, user_id: int, event: dict) -> int:
        return await self._send([c for c in self._conns if c["user_id"] == user_id], event)

    async def send_to_outpost(self, outpost_id: int, event: dict) -> int:
        return await self._send(
            [c for c in self._conns if c["role"] == "outpost" and c["outpost_id"] == outpost_id], event
        )

    async def send_to_staff(self, event: dict, exclude_user_id: int | None = None) -> int:
        return await self._send(
            [c for c in self._conns if c["role"] in STAFF_ROLES and c["user_id"] != exclude_user_id], event
        )


manager = ConnectionManager()


def publish(event: dict, outpost_id: int | None = None) -> None:
    """Called from normal (threaded) endpoints to push an event to WebSocket clients."""
    try:
        anyio.from_thread.run(manager.broadcast, event, outpost_id)
    except Exception:
        log.exception("Could not publish WebSocket event")
