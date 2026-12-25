import sys
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

if getattr(sys, "frozen", False):
    ROOT_DIR = Path(sys.executable).resolve().parent
else:
    ROOT_DIR = Path(__file__).resolve().parent.parent.parent

ROOT_ENV_FILE = ROOT_DIR / ".env"


class Settings(BaseSettings):
    BACKEND_PORT: int = 8000
    FRONTEND_PORT: int = 5173

    # MongoDB Atlas / Local MongoDB
    MONGO_URL: str = "mongodb://127.0.0.1:27017"
    MONGO_DB: str = "alpha_db"

    REDIS_URL: str = "redis://127.0.0.1:6379/0"

    SECRET_KEY: str = "alpha_creative_secret_key_2026"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 43200
    ENVIRONMENT: str = "development"
    ALLOWED_ORIGINS: str = "*"

    # Super Admin bypass (works even if DB is empty)
    SUPER_ADMIN_EMAIL: str = "admin@alphacreative.com"
    SUPER_ADMIN_PASSWORD: str = "AlphaAdmin@2026"

    model_config = SettingsConfigDict(
        env_file=str(ROOT_ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
