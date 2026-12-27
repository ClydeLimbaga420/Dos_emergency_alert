from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "DOS EMERGENCY"
    environment: str = "development"
    host: str = "0.0.0.0"
    port: int = 8000
    database_url: str = "sqlite:///./data/dos_emergency.db"
    secret_key: str = "dev-only-change-me"
    access_token_expire_minutes: int = 480
    upload_dir: str = "./uploads"
    max_upload_mb: int = 8
    max_photos_per_incident: int = 5
    login_max_failures: int = 5
    login_lockout_minutes: int = 5
    outpost_online_seconds: int = 90
    display_token_days: int = 30
    stun_urls: str = ""          # comma separated, e.g. stun:stun.l.google.com:19302 (optional)
    turn_url: str = ""           # e.g. turn:10.10.0.1:3478 (optional, needed across mobile networks)
    turn_username: str = ""
    turn_password: str = ""
    ssl_certfile: str = ""
    ssl_keyfile: str = ""
    # Command-center (barangay hall) coordinates: map picker starts here and stays near it
    map_center_lat: float = 9.654527
    map_center_lng: float = 123.324693
    map_radius_km: float = 3.0

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()

DEFAULT_KEYS = {"CHANGE_ME", "dev-only-change-me", ""}
