from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+asyncpg://cafe_app:app_dev@localhost:5432/cafe"
    migrations_url: str = "postgresql+asyncpg://cafe_owner:owner_dev@localhost:5432/cafe"


settings = Settings()
