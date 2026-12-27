import hashlib
import json
import logging
from contextlib import asynccontextmanager
from html import escape
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.bootstrap import init_db
from app.config import DEFAULT_KEYS, settings
from app.routers import audit, auth, health, incidents, outposts, users, webrtc
from app.tiles import router as tiles_router
from app.ws import routes as ws_routes

log = logging.getLogger("dos")
ROOT = Path(__file__).resolve().parents[2]  # the dos-emergency folder


@asynccontextmanager
async def lifespan(app: FastAPI):
    if settings.secret_key in DEFAULT_KEYS:
        if settings.environment != "development":
            raise RuntimeError("SECRET_KEY is not set. Edit .env before running in production.")
        log.warning("Using the default SECRET_KEY. Run setup.bat or set SECRET_KEY in .env.")
    init_db()
    yield


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    # Sending our origin as Referer lets map tile servers identify this app.
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    # Camera/microphone/location only for this site
    response.headers.setdefault("Permissions-Policy", "camera=(self), microphone=(self), geolocation=(self)")
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    elif request.url.path.startswith(("/dashboard", "/outpost", "/shared")):
        # Always revalidate front-end files so updated alarms/UI load on reload.
        response.headers["Cache-Control"] = "no-cache, must-revalidate"
    return response


app.include_router(health.router)
app.include_router(auth.router)
app.include_router(users.router)
app.include_router(outposts.router)
app.include_router(incidents.router)
app.include_router(audit.router)
app.include_router(webrtc.router)
app.include_router(tiles_router)
app.include_router(ws_routes.router)


@app.get("/download", response_class=HTMLResponse)
def download_page():
    """Lists the Android APK(s) placed in android/dist (reachable on LAN/VPN only)."""
    dist = ROOT / "android" / "dist"
    rows = ""
    for f in sorted(dist.glob("*.apk")) if dist.exists() else []:
        sha = hashlib.sha256(f.read_bytes()).hexdigest()
        rows += (
            f"<li><a href='/apk/{escape(f.name)}' style='font-size:1.3em'>{escape(f.name)}</a> "
            f"({f.stat().st_size // 1024} KB)<br><small>SHA-256: {sha}</small></li>"
        )
    if not rows:
        rows = "<li>No APK has been placed in android/dist yet.</li>"
    return f"""<html><head><meta name=viewport content="width=device-width,initial-scale=1">
    <title>Download</title></head><body style="font-family:sans-serif;max-width:640px;margin:2em auto;padding:0 1em">
    <h1>{escape(settings.app_name)} app</h1><ul>{rows}</ul>
    <p>After downloading, open the file and allow "Install unknown apps" if Android asks.</p></body></html>"""


def _load_areas() -> list[dict]:
    """Editable list of named areas near the command center (server/areas.json)."""
    path = ROOT / "server" / "areas.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        data = []
    areas = []
    if isinstance(data, list):
        for item in data:
            if not isinstance(item, dict):
                continue
            name = str(item.get("name", "")).strip()
            try:
                lat = float(item["lat"])
                lng = float(item["lng"])
            except Exception:
                continue
            if name:
                areas.append({"name": name, "lat": lat, "lng": lng})
    if not areas:
        areas = [{"name": "Barangay Hall (Command Center)", "lat": settings.map_center_lat, "lng": settings.map_center_lng}]
    return areas


@app.get("/api/map-config", include_in_schema=False)
def map_config():
    """Command-center coordinates and named areas for the outpost map picker."""
    return {
        "lat": settings.map_center_lat,
        "lng": settings.map_center_lng,
        "radius_km": settings.map_radius_km,
        "zoom": 16,
        "areas": _load_areas(),
    }


@app.get("/", include_in_schema=False)
def home():
    # Send users straight to the command center.
    return RedirectResponse(url="/dashboard/", status_code=307)


# Static front-ends (mounted last so they never shadow the API)
for url, folder in (("/dashboard", "dashboard"), ("/outpost", "outpost-app"), ("/shared", "shared"), ("/apk", "android/dist")):
    path = ROOT / folder
    if path.is_dir():
        app.mount(url, StaticFiles(directory=path, html=True), name=folder)
