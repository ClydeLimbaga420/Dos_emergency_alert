import hashlib
import logging
from contextlib import asynccontextmanager
from html import escape
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from app.bootstrap import init_db
from app.config import DEFAULT_KEYS, settings
from app.routers import audit, auth, health, incidents, outposts, users, webrtc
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
    response.headers.setdefault("Referrer-Policy", "no-referrer")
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


@app.get("/", response_class=HTMLResponse)
def home():
    return f"""
    <html><head><meta name=viewport content="width=device-width,initial-scale=1"><title>{escape(settings.app_name)}</title></head>
    <body style="font-family:sans-serif;text-align:center;margin-top:10vh;line-height:2">
      <h1>{escape(settings.app_name)}</h1>
      <p>Barangay Poblacion Dos, Malabuyoc, Cebu</p>
      <p style="color:green;font-size:1.5em">Server is running</p>
      <p><a href="/dashboard/">Command center</a> &middot; <a href="/dashboard/tv.html">TV board</a> &middot;
         <a href="/outpost/">Outpost app</a> &middot; <a href="/download">Android app</a></p>
      <p><a href="/api/health">/api/health</a> &middot; <a href="/docs">API docs</a></p>
    </body></html>
    """


# Static front-ends (mounted last so they never shadow the API)
for url, folder in (("/dashboard", "dashboard"), ("/outpost", "outpost-app"), ("/shared", "shared"), ("/apk", "android/dist")):
    path = ROOT / folder
    if path.is_dir():
        app.mount(url, StaticFiles(directory=path, html=True), name=folder)
