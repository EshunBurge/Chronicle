from functools import lru_cache

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: str = "development"  # "production" turns on Secure cookies
    database_url: str = "postgresql+psycopg://chronicle:chronicle@localhost:5432/chronicle"
    redis_url: str = ""
    app_url: str = "http://localhost:5173"
    allowed_origins: str = "http://localhost:5173,http://localhost:8000"
    session_days: int = 30
    image_storage: str = "database"  # or "disk", if you have a persistent volume
    upload_dir: str = "./uploads"
    max_images_per_user: int = 100
    signup_code: str = ""  # when set, new accounts must enter it
    # Header your host sets to the visitor's address, e.g. "cf-connecting-ip" on Render.
    client_ip_header: str = ""
    render_external_url: str = ""  # set by Render itself
    resend_api_key: str = ""  # email over HTTPS, for hosts that block SMTP
    static_dir: str = "../frontend/dist"
    rate_limit_enabled: bool = True

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "chronicle@localhost"

    tmdb_api_key: str = ""
    igdb_client_id: str = ""
    igdb_client_secret: str = ""
    contact_email: str = ""  # sent to MusicBrainz and Open Library in the User-Agent

    vapid_private_key: str = ""
    vapid_public_key: str = ""

    @field_validator("database_url")
    @classmethod
    def use_psycopg(cls, url: str) -> str:
        """Hosts hand out postgres:// addresses; SQLAlchemy needs the driver named."""
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix):]
        return url

    @model_validator(mode="after")
    def default_address(self):
        if self.render_external_url:
            given = self.model_fields_set
            if "app_url" not in given or not self.app_url:
                self.app_url = self.render_external_url
            if "allowed_origins" not in given or not self.allowed_origins:
                self.allowed_origins = self.render_external_url
        return self

    @property
    def email_enabled(self) -> bool:
        return bool(self.resend_api_key or self.smtp_host)

    @property
    def production(self) -> bool:
        return self.environment == "production"

    @property
    def origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
