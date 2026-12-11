"""Application configuration loaded from environment variables."""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for the Tsunade backend."""

    env: str = "development"
    host: str = "0.0.0.0"
    port: int = 8000
    db_path: str = "./data/tsunade.db"
    log_level: str = "info"

    model_config = SettingsConfigDict(
        env_prefix="TSUNADE_",
        env_file=".env",
        extra="ignore",
    )


settings = Settings()
