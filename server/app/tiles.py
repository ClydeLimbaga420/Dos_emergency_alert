"""Local map tile proxy with an on-disk cache.

The browser loads tiles from this server (/tiles/...), which avoids third-party
CORS / Referrer-Policy / mixed-content blocks and keeps tile usage polite:
every upstream request identifies this app and tiles are cached for reuse
(including when the internet drops).
"""
import logging
import time
from pathlib import Path

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, Response

from app.config import settings

router = APIRouter(prefix="/tiles", tags=["tiles"])
log = logging.getLogger("dos")

UPSTREAM = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
USER_AGENT = "DOS-EMERGENCY/1.0 (Barangay Poblacion Dos, Malabuyoc, Cebu; emergency response dashboard)"
CACHE_DIR = Path(settings.upload_dir) / "tiles"
MAX_ZOOM = 19
CACHE_TTL = 30 * 24 * 3600  # 30 days
UPSTREAM_COOLDOWN = 600      # pause upstream requests for 10 min after a refusal
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"

_blocked_until = 0.0


def _cache_path(z: int, x: int, y: int) -> Path:
    return CACHE_DIR / str(z) / str(x) / f"{y}.png"


def _cached(path: Path, max_age: int):
    if not path.is_file():
        return None
    return FileResponse(
        path,
        media_type="image/png",
        headers={"Cache-Control": f"public, max-age={max_age}", "X-DOS-Tile": "cache"},
    )


@router.get("/{z}/{x}/{y}.png")
async def get_tile(z: int, x: int, y: int, request: Request):
    global _blocked_until
    if z < 0 or z > MAX_ZOOM or x < 0 or y < 0 or x >= 2 ** z or y >= 2 ** z:
        raise HTTPException(status_code=404, detail="Invalid tile coordinates")

    path = _cache_path(z, x, y)
    now = time.time()
    if path.is_file() and now - path.stat().st_mtime <= CACHE_TTL:
        return _cached(path, 86400)

    if now < _blocked_until:
        # Still serve an old cached tile while the upstream tile server is refusing requests.
        return _cached(path, 300) or Response(status_code=503, headers={"X-DOS-Tile": "offline"})

    proto = request.headers.get("x-forwarded-proto", request.url.scheme)
    host = request.headers.get("host", "localhost:8000")
    referer = f"{proto}://{host}/dashboard/"
    url = UPSTREAM.format(z=z, x=x, y=y)
    try:
        async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
            res = await client.get(url, headers={"User-Agent": USER_AGENT, "Referer": referer})
        if res.status_code == 200 and res.content.startswith(PNG_MAGIC) and len(res.content) < 2_000_000:
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            tmp.write_bytes(res.content)
            tmp.replace(path)
            return Response(
                content=res.content,
                media_type="image/png",
                headers={"Cache-Control": "public, max-age=86400", "X-DOS-Tile": "live"},
            )
        if res.status_code in (403, 429, 503):
            _blocked_until = time.time() + UPSTREAM_COOLDOWN
            log.warning("Tile server returned %s; using cached/offline tiles for %s min",
                        res.status_code, UPSTREAM_COOLDOWN // 60)
    except (httpx.HTTPError, OSError) as e:
        log.debug("Tile fetch failed for %s/%s/%s: %s", z, x, y, e)

    return _cached(path, 300) or Response(status_code=503, headers={"X-DOS-Tile": "offline"})
