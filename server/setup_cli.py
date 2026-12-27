"""One-shot setup script for DOS EMERGENCY (no Docker, no code edits needed).

Run on the server PC:
    python setup_cli.py        (or double-click setup_all.bat in the project root)

It asks for everything required before the system is ready to use:
  - admin username, full name and password
  - command-center (admin) coordinates, map radius and named areas
  - Tailscale IP / MagicDNS name and local LAN IP (saved to .env and a matching
    HTTPS certificate is generated; the code reads these from .env)
  - optional outposts, dispatchers, outpost logins and TV display login

Only generated/config files are written (.env, areas.json, certs, addresses.txt,
and the database). No source or doc file in the codebase is modified.
"""
from __future__ import annotations

import getpass
import ipaddress
import json
import os
import re
import secrets
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENV_PATH = ROOT / ".env"
AREAS_PATH = ROOT / "areas.json"
CERTS_DIR = ROOT / "certs"
DATA_DIR = ROOT / "data"
UPLOADS_DIR = ROOT / "uploads"
ADDRESSES_PATH = ROOT / "addresses.txt"


def prompt(text: str, default: str | None = None) -> str:
    suffix = f" [{default}]" if default not in (None, "") else ""
    while True:
        try:
            value = input(f"{text}{suffix}: ").strip()
        except EOFError:
            print("\nSetup cancelled.")
            sys.exit(1)
        if value:
            return value
        if default is not None:
            return str(default)
        print("  This field is required.")


def prompt_float(text: str, default: float) -> float:
    while True:
        try:
            return float(prompt(text, str(default)))
        except ValueError:
            print("  Enter a valid number (example: 9.654527).")


def prompt_int(text: str, default: int, minimum: int = 0) -> int:
    while True:
        try:
            value = int(prompt(text, str(default)))
        except ValueError:
            print("  Enter a whole number.")
            continue
        if value < minimum:
            print(f"  Must be at least {minimum}.")
            continue
        return value


def prompt_yes_no(text: str, default_yes: bool = True) -> bool:
    suffix = "Y/n" if default_yes else "y/N"
    while True:
        try:
            raw = input(f"{text} [{suffix}]: ").strip().lower()
        except EOFError:
            print("\nSetup cancelled.")
            sys.exit(1)
        if not raw:
            return default_yes
        if raw in ("y", "yes"):
            return True
        if raw in ("n", "no"):
            return False
        print("  Please answer y or n.")


def prompt_password(label: str) -> str:
    while True:
        try:
            password = getpass.getpass(f"{label} (8-72 characters): ")
        except EOFError:
            print("\nSetup cancelled.")
            sys.exit(1)
        if not 8 <= len(password) <= 72:
            print("  Password must be 8 to 72 characters.")
            continue
        try:
            confirm = getpass.getpass("Confirm password: ")
        except EOFError:
            print("\nSetup cancelled.")
            sys.exit(1)
        if password != confirm:
            print("  Passwords do not match. Try again.")
            continue
        return password


def load_existing_env() -> dict[str, str]:
    env: dict[str, str] = {}
    if ENV_PATH.exists():
        for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
            if not line or line.strip().startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip()
    return env


def write_env(values: dict[str, str], existing: dict[str, str]) -> None:
    def get(key: str, default: str = "") -> str:
        return values.get(key, existing.get(key, default))

    lines = [
        "APP_NAME=DOS EMERGENCY",
        f"ENVIRONMENT={get('ENVIRONMENT', 'production')}",
        "HOST=0.0.0.0",
        f"PORT={get('PORT', '8000')}",
        "DATABASE_URL=sqlite:///./data/dos_emergency.db",
        f"SECRET_KEY={get('SECRET_KEY') or secrets.token_hex(32)}",
        "ACCESS_TOKEN_EXPIRE_MINUTES=480",
        "UPLOAD_DIR=./uploads",
        "MAX_UPLOAD_MB=8",
        "MAX_PHOTOS_PER_INCIDENT=5",
        "LOGIN_MAX_FAILURES=5",
        "LOGIN_LOCKOUT_MINUTES=5",
        "OUTPOST_ONLINE_SECONDS=90",
        "DISPLAY_TOKEN_DAYS=30",
        f"STUN_URLS={get('STUN_URLS')}",
        f"TURN_URL={get('TURN_URL')}",
        f"TURN_USERNAME={get('TURN_USERNAME')}",
        f"TURN_PASSWORD={get('TURN_PASSWORD')}",
        f"SSL_CERTFILE={get('SSL_CERTFILE', 'certs/server.crt')}",
        f"SSL_KEYFILE={get('SSL_KEYFILE', 'certs/server.key')}",
        "# Command-center coordinates (outpost map picker centers on this point)",
        f"MAP_CENTER_LAT={get('MAP_CENTER_LAT', '9.654527')}",
        f"MAP_CENTER_LNG={get('MAP_CENTER_LNG', '123.324693')}",
        f"MAP_RADIUS_KM={get('MAP_RADIUS_KM', '3')}",
        "# Addresses phones/PCs use (LAN IP + Tailscale IP/hostname)",
        f"SERVER_ADDRESSES={get('SERVER_ADDRESSES')}",
    ]
    ENV_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")


def make_cert(names: list[str]) -> str:
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID

    names = list(dict.fromkeys(["localhost", "127.0.0.1", *[n.strip() for n in names if n.strip()]]))
    sans = []
    for n in names:
        try:
            sans.append(x509.IPAddress(ipaddress.ip_address(n)))
        except ValueError:
            sans.append(x509.DNSName(n))

    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([
        x509.NameAttribute(NameOID.COMMON_NAME, "DOS EMERGENCY Server"),
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Barangay Poblacion Dos"),
    ])
    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + timedelta(days=825))
        .add_extension(x509.SubjectAlternativeName(sans), critical=False)
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(x509.ExtendedKeyUsage([x509.oid.ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
        .sign(key, hashes.SHA256())
    )

    CERTS_DIR.mkdir(parents=True, exist_ok=True)
    (CERTS_DIR / "server.crt").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    (CERTS_DIR / "server.key").write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.TraditionalOpenSSL,
            serialization.NoEncryption(),
        )
    )
    return ":".join(f"{b:02X}" for b in cert.fingerprint(hashes.SHA256()))


def configure_areas(center_lat: float, center_lng: float) -> None:
    print("\n=== Named areas (outpost dropdown, near the command center) ===")
    print("These appear in the outpost app. Edit server/areas.json anytime and restart the server.")
    if AREAS_PATH.exists() and not prompt_yes_no("areas.json already exists. Replace it now?", False):
        try:
            data = json.loads(AREAS_PATH.read_text(encoding="utf-8"))
            if isinstance(data, list) and data:
                print(f"  Keeping existing {len(data)} area(s).")
                return
        except Exception:
            pass

    count = prompt_int("How many named areas (including the barangay hall)", 3, minimum=1)
    areas: list[dict] = []
    for i in range(count):
        print(f"\n  Area {i + 1}/{count} (press Enter to use the command-center coordinates)")
        name = prompt("  Area name", "Barangay Hall (Command Center)" if i == 0 else f"Area {i + 1}")
        lat = prompt_float("  Latitude", center_lat)
        lng = prompt_float("  Longitude", center_lng)
        areas.append({"name": name, "lat": lat, "lng": lng})

    AREAS_PATH.write_text(json.dumps(areas, indent=2) + "\n", encoding="utf-8")
    print(f"  Saved {len(areas)} area(s) to areas.json.")


def configure_addresses(existing: dict[str, str]) -> tuple[dict[str, str], str]:
    """Collect Tailscale + LAN addresses, update README examples, generate HTTPS cert."""
    print("\n=== Server addresses (Tailscale / LAN) ===")
    print("Find your Tailscale IP with `tailscale ip -4` (e.g. 100.88.1.2) or use your MagicDNS name.")
    saved = [n for n in existing.get("SERVER_ADDRESSES", "").replace(",", " ").split() if n]
    tail_default = next((n for n in saved if n.startswith("100.") or n.endswith(".ts.net")), "")
    if not tail_default:
        # Offer the live Tailscale IP if the Tailscale app is installed on this PC
        try:
            out = subprocess.run(["tailscale", "ip", "-4"], capture_output=True, text=True, timeout=4)
            detected = out.stdout.strip().splitlines()
            if out.returncode == 0 and detected:
                tail_default = detected[0].strip()
                print(f"  Detected Tailscale IP: {tail_default}")
        except Exception:
            pass
    lan_default = next((n for n in saved if re.fullmatch(r"192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+", n)), "")

    tailscale = prompt("Tailscale IP or MagicDNS hostname", tail_default)
    lan_ip = prompt("Local LAN IP (optional, for devices on the same Wi-Fi)", lan_default)

    addresses = [tailscale] + ([lan_ip] if lan_ip and lan_ip != tailscale else [])
    values = {"SERVER_ADDRESSES": " ".join(dict.fromkeys(addresses))}

    print("\n=== HTTPS certificate ===")
    if prompt_yes_no("Generate/configure the self-signed HTTPS certificate for these addresses?", True):
        names = list(addresses)
        fingerprint = make_cert(names)
        values["SSL_CERTFILE"] = "certs/server.crt"
        values["SSL_KEYFILE"] = "certs/server.key"
        print(f"  Certificate created for: {', '.join(dict.fromkeys(['localhost', '127.0.0.1', *names]))}")
        print(f"  SHA-256 fingerprint (for the Android app): {fingerprint}")
    else:
        fingerprint = ""
        print("  Keeping existing certificate settings.")

    return values, fingerprint


def configure_accounts() -> None:
    from sqlalchemy import select

    from app.bootstrap import init_db
    from app.database import SessionLocal
    from app.models import Outpost, User
    from app.security import hash_password

    print("\n=== Administrator account ===")
    init_db()
    with SessionLocal() as db:
        existing_admins = db.scalars(select(User).where(User.role == "admin")).all()
        if existing_admins:
            print("  Existing admin(s): " + ", ".join(u.username for u in existing_admins))
            if not prompt_yes_no("Create another admin account?", False):
                return

        def add_user(default_role: str, label: str, outpost_id: int | None = None) -> None:
            username = prompt(f"{label} username", "admin" if default_role == "admin" else "").lower()
            while db.scalar(select(User).where(User.username == username)):
                print(f"  Username '{username}' already exists.")
                username = prompt("Choose a different username").lower()
            full_name = prompt(f"{label} full name", "Barangay Administrator" if default_role == "admin" else username)
            password = prompt_password(f"{label} password")
            db.add(User(username=username, full_name=full_name, password_hash=hash_password(password),
                        role=default_role, outpost_id=outpost_id))
            db.commit()
            print(f"  {label.capitalize()} account '{username}' created.")

        add_user("admin", "Admin")

        if not prompt_yes_no("\nSet up outposts and their login accounts now?", True):
            return

        existing_outposts = db.scalars(select(Outpost)).all()
        if existing_outposts:
            print("  Existing outpost(s): " + ", ".join(o.name for o in existing_outposts))
        outposts = list(existing_outposts)
        n = prompt_int("How many outposts to add", 0, minimum=0)
        center_lat = float(os.environ.get("MAP_CENTER_LAT", "9.654527"))
        center_lng = float(os.environ.get("MAP_CENTER_LNG", "123.324693"))
        for _ in range(n):
            code = prompt("  Outpost code (short unique ID)", f"OP{len(outposts) + 1}").upper()
            while db.scalar(select(Outpost).where(Outpost.code == code)):
                print("  Code already exists.")
                code = prompt("  Different outpost code").upper()
            name = prompt("  Outpost name", code)
            area = prompt("  Area (optional)", "")
            lat = prompt_float("  Outpost latitude", center_lat)
            lng = prompt_float("  Outpost longitude", center_lng)
            o = Outpost(code=code, name=name, area=area or None, latitude=lat, longitude=lng)
            db.add(o)
            db.commit()
            outposts.append(o)
            print(f"  Outpost '{name}' ({code}) created.")

        if outposts and prompt_yes_no("\nCreate login accounts for the outposts?", True):
            for o in outposts:
                users = db.scalars(select(User).where(User.outpost_id == o.id)).all()
                if users:
                    print(f"  {o.name} already has: {', '.join(u.username for u in users)}")
                    continue
                if prompt_yes_no(f"Create an outpost login for {o.name}?", True):
                    add_user("outpost", f"Outpost ({o.code})", outpost_id=o.id)

        if prompt_yes_no("\nCreate a dispatcher account (command center)?", False):
            add_user("dispatcher", "Dispatcher")
        if prompt_yes_no("Create a TV/display account (read-only board)?", False):
            add_user("display", "Display")


def main() -> int:
    os.chdir(ROOT)
    print("=" * 64)
    print("DOS EMERGENCY - complete first-time setup")
    print("Barangay Poblacion Dos, Malabuyoc, Cebu")
    print("=" * 64)
    print(f"Setup folder: {ROOT}")

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    CERTS_DIR.mkdir(parents=True, exist_ok=True)

    existing = load_existing_env()
    if existing and not prompt_yes_no(".env already exists. Reconfigure everything?", True):
        print("Keeping existing server settings.")
        addr_values = {}
        fingerprint = ""
    else:
        print("\n=== Server settings ===")
        port = prompt_int("Server port", int(existing.get("PORT", "8000")), minimum=1)
        env_name = prompt("Environment (production/development)", existing.get("ENVIRONMENT", "production"))
        secret = existing.get("SECRET_KEY")
        if secret in (None, "", "CHANGE_ME", "dev-only-change-me"):
            secret = secrets.token_hex(32)

        print("\n=== Command-center location (admin / barangay hall coordinates) ===")
        center_lat = prompt_float("Command center latitude", float(existing.get("MAP_CENTER_LAT", "9.654527")))
        center_lng = prompt_float("Command center longitude", float(existing.get("MAP_CENTER_LNG", "123.324693")))
        radius_km = prompt_float("Map area radius around command center (km)", float(existing.get("MAP_RADIUS_KM", "3")))

        configure_areas(center_lat, center_lng)
        addr_values, fingerprint = configure_addresses(existing)

        print("\n=== Call relay (optional; leave blank on LAN or Tailscale) ===")
        turn_url = prompt("TURN server URL (e.g. turn:10.10.0.1:3478), or Enter to skip", existing.get("TURN_URL", ""))
        turn_user = prompt("TURN username, or Enter to skip", existing.get("TURN_USERNAME", "")) if turn_url else ""
        turn_pass = getpass.getpass("TURN password, or Enter to skip: ") if turn_url else ""

        write_env({
            "ENVIRONMENT": env_name,
            "PORT": str(port),
            "SECRET_KEY": secret,
            "MAP_CENTER_LAT": str(center_lat),
            "MAP_CENTER_LNG": str(center_lng),
            "MAP_RADIUS_KM": str(radius_km),
            "TURN_URL": turn_url,
            "TURN_USERNAME": turn_user,
            "TURN_PASSWORD": turn_pass,
            **addr_values,
        }, existing)
        print(f"  Saved {ENV_PATH.name}.")

    # Make sure the app picks up the freshly written .env before DB/admin setup.
    for k, v in load_existing_env().items():
        os.environ[k] = v

    configure_accounts()

    env = load_existing_env()
    port = env.get("PORT", "8000")
    addresses = [a for a in env.get("SERVER_ADDRESSES", "").split() if a]
    urls = ["https://localhost:" + port + "/dashboard/"] + [
        "https://" + a + ":" + port + "/dashboard/" for a in addresses
    ]
    ADDRESSES_PATH.write_text(
        "DOS EMERGENCY - ready-to-use addresses\n\n" +
        "\n".join(urls) + "\n\n" +
        ("Android app SHA-256 certificate fingerprint: " + fingerprint + "\n" if fingerprint else "") +
        "Dashboard: /dashboard/   TV board: /dashboard/tv.html   Outpost app: /outpost/\n",
        encoding="utf-8",
    )

    print("\n" + "=" * 64)
    print("SETUP COMPLETE")
    print("=" * 64)
    print("Start the server:  start_server.bat   (or: python run_server.py)")
    print("Open the dashboard:")
    for u in urls:
        print("  " + u)
    print("Outpost app: replace /dashboard/ with /outpost/ on phone URLs.")
    print(f"All addresses also saved to {ADDRESSES_PATH.name}.")
    print("If the browser shows a certificate warning, choose Advanced -> Continue once")
    print("(or use a trusted Tailscale cert; see README section 4, Option B).")
    return 0


if __name__ == "__main__":
    sys.path.insert(0, str(ROOT))
    raise SystemExit(main())
