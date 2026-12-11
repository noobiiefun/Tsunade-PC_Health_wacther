"""Configuration for Katsuyu client agent."""

from pydantic_settings import BaseSettings, SettingsConfigDict


class ClientSettings(BaseSettings):
    """Runtime settings for Katsuyu."""

    server_url: str = "http://127.0.0.1:8000"
    sample_interval_s: int = 10
    spool_db_path: str = "./spool/katsuyu_spool.db"

    model_config = SettingsConfigDict(
        env_prefix="KATSUYU_",
        env_file=".env",
        extra="ignore",
    )


settings = ClientSettings()
