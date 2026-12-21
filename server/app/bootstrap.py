from pathlib import Path

from sqlalchemy.engine import make_url

from app.config import settings
from app.database import Base, engine


def ensure_dirs() -> None:
    Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
    url = make_url(settings.database_url)
    if url.get_backend_name() == "sqlite" and url.database:
        Path(url.database).parent.mkdir(parents=True, exist_ok=True)


def init_db() -> None:
    import app.models  # noqa: F401  (register tables)

    ensure_dirs()
    Base.metadata.create_all(engine)
