"""Create the first administrator account (run once, or to add more admins)."""
import getpass
import sys

from sqlalchemy import select

from app.bootstrap import init_db
from app.database import SessionLocal
from app.models import User
from app.security import hash_password


def main() -> int:
    init_db()
    username = (input("Admin username [admin]: ").strip() or "admin").lower()
    full_name = input("Full name [Barangay Administrator]: ").strip() or "Barangay Administrator"
    password = getpass.getpass("Password (8-72 characters): ")
    if not 8 <= len(password) <= 72:
        print("Password must be 8 to 72 characters.")
        return 1
    if password != getpass.getpass("Confirm password: "):
        print("Passwords do not match.")
        return 1

    with SessionLocal() as db:
        if db.scalar(select(User).where(User.username == username)):
            print(f"User '{username}' already exists.")
            return 1
        db.add(User(username=username, full_name=full_name, password_hash=hash_password(password), role="admin"))
        db.commit()
    print(f"Admin account '{username}' created.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
