"""Generate a random SECRET_KEY in .env if it still has the placeholder."""
import secrets
from pathlib import Path

p = Path(".env")
if p.exists():
    text = p.read_text(encoding="utf-8")
    if "SECRET_KEY=CHANGE_ME" in text:
        text = text.replace("SECRET_KEY=CHANGE_ME", f"SECRET_KEY={secrets.token_hex(32)}")
        p.write_text(text, encoding="utf-8")
        print("Generated a random SECRET_KEY in .env")
