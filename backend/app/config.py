from functools import lru_cache
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "DRAINSENTINEL AI"
    ENVIRONMENT: str = "development"
    DEMO_MODE: bool = True

    DATABASE_URL: str = "sqlite:///./drainsentinel.db"
    SECRET_KEY: str = "dev-only-change-in-production-drainsentinel-2026"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173"

    UPLOAD_DIR: str = "./uploads"
    MAX_UPLOAD_MB: int = 10

    YOLO_MODEL_PATH: str = ""
    CONFIDENCE_UNCERTAIN_THRESHOLD: float = 0.55

    OPEN_METEO_BASE_URL: str = "https://api.open-meteo.com/v1/forecast"
    WEATHER_CACHE_TTL_SECONDS: int = 900

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def upload_path(self) -> Path:
        path = Path(self.UPLOAD_DIR)
        path.mkdir(parents=True, exist_ok=True)
        return path


@lru_cache
def get_settings() -> Settings:
    return Settings()
