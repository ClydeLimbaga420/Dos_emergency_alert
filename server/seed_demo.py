"""DEVELOPMENT ONLY: create demo outposts and accounts for testing."""
import getpass
import sys

from sqlalchemy import select

from app.bootstrap import init_db
from app.config import settings
from app.database import SessionLocal
from app.models import Outpost, User
from app.security import hash_password


def main() -> int:
    if settings.environment != "development":
        print("Refusing to seed demo data outside ENVIRONMENT=development.")
        return 1
    init_db()
    password = getpass.getpass("Password to use for ALL demo accounts (8-72 chars): ")
    if not 8 <= len(password) <= 72:
        print("Password must be 8 to 72 characters.")
        return 1
    pw_hash = hash_password(password)

    with SessionLocal() as db:
        def get_or_create_user(username, full_name, role, outpost_id=None):
            if db.scalar(select(User).where(User.username == username)):
                return
            db.add(User(username=username, full_name=full_name, password_hash=pw_hash, role=role, outpost_id=outpost_id))

        get_or_create_user("dispatcher1", "Demo Dispatcher", "dispatcher")
        for n in (1, 2, 3):
            code = f"OP{n}"
            outpost = db.scalar(select(Outpost).where(Outpost.code == code))
            if outpost is None:
                outpost = Outpost(code=code, name=f"Outpost {n}")
                db.add(outpost)
                db.flush()
            get_or_create_user(f"outpost{n}", f"Outpost {n} Operator", "outpost", outpost.id)
        db.commit()
    print("Created: dispatcher1, outpost1, outpost2, outpost3 (and outposts OP1-OP3).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
