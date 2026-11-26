"""Typed settings, read from the environment or Backend/.env."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    environment: str = "development"  # "development" | "production"
    database_url: str = "postgresql+asyncpg://sahayata:sahayata@localhost:5432/sahayata"

    # Comma-separated list of browser origins allowed to call the API with cookies.
    cors_origins: str = "http://localhost:5173"

    session_days: int = 30
    session_cookie: str = "sahayata_session"

    # Google Sign-In: OAuth client ID from Google Cloud Console. Empty disables it.
    google_client_id: str = ""

    # Uploaded photos (local disk in dev; swap for object storage in production).
    media_dir: Path = BACKEND_DIR / "media"
    public_base_url: str = "http://localhost:8000"

    # Optional local vision model served by Ollama. Empty model disables it.
    ollama_url: str = "http://localhost:11434"
    ollama_model: str = ""
    ollama_timeout_s: float = 45.0

    duplicate_radius_m: float = Field(default=50.0, gt=0)
    auto_verify_hours: int = 72
    jobs_interval_s: int = 300

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def sync_database_url(self) -> str:
        """Alembic uses the synchronous psycopg driver."""
        return self.database_url.replace("+asyncpg", "+psycopg")


@lru_cache
def get_settings() -> Settings:
    return Settings()
