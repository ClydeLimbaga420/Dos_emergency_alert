"""Back up the SQLite database (safe while the server is running).

Usage:  python backup_db.py            -> backups/dos_emergency_YYYYMMDD_HHMMSS.db
        python backup_db.py --uploads  -> also zips the uploaded photos
"""
import shutil
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

from sqlalchemy.engine import make_url

from app.config import settings

KEEP = 30


def main() -> int:
    url = make_url(settings.database_url)
    if url.get_backend_name() != "sqlite":
        print("This script only backs up SQLite. For PostgreSQL use pg_dump.")
        return 1
    source = Path(url.database)
    if not source.exists():
        print(f"Database not found: {source}")
        return 1

    backups = Path("backups")
    backups.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    dest = backups / f"dos_emergency_{stamp}.db"

    src, dst = sqlite3.connect(source), sqlite3.connect(dest)
    with dst:
        src.backup(dst)
    src.close()
    dst.close()
    print(f"Database backed up to {dest}")

    if "--uploads" in sys.argv and Path(settings.upload_dir).exists():
        archive = shutil.make_archive(str(backups / f"uploads_{stamp}"), "zip", settings.upload_dir)
        print(f"Uploads archived to {archive}")

    for old in sorted(backups.glob("dos_emergency_*.db"))[:-KEEP]:
        old.unlink()
    return 0


if __name__ == "__main__":
    sys.exit(main())
