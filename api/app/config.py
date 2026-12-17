from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL


class Settings(BaseSettings):
    # ../.env = raiz do repositório (o mesmo arquivo que o docker compose lê);
    # api/.env, se existir, tem prioridade
    model_config = SettingsConfigDict(env_file=("../.env", ".env"), extra="ignore")

    db_host: str = "localhost"
    db_port: int = 5432
    db_data: str = "cafe"
    db_user: str = "postgres"
    db_pass: str = "postgres"
    db_cafe_user: str = "cafe_app"
    db_cafe_pass: str = "app_dev"

    environment: str = "dev"  # "prod" liga as verificações de segurança abaixo
    jwt_secret: str = "dev-only-insecure-secret-change-me-0123456789"
    access_token_minutes: int = 480
    cookie_secure: bool = False  # true em produção (HTTPS)
    max_owned_tenants: int = (
        3  # cafeterias que um mesmo usuário pode criar (evita acúmulo de slugs)
    )

    @model_validator(mode="after")
    def _check_production_security(self) -> "Settings":
        if self.environment == "prod":
            if self.jwt_secret.startswith("dev-only") or len(self.jwt_secret) < 32:
                raise ValueError("JWT_SECRET precisa ser definido (32+ caracteres) em produção")
            if not self.cookie_secure:
                raise ValueError("COOKIE_SECURE precisa ser true em produção")
        return self

    def _url(self, user: str, password: str) -> URL:
        # URL.create escapa caracteres especiais da senha (@, :, /, ...)
        return URL.create(
            "postgresql+asyncpg",
            username=user,
            password=password,
            host=self.db_host,
            port=self.db_port,
            database=self.db_data,
        )

    @property
    def database_url(self) -> URL:
        """Runtime da API (papel sem BYPASSRLS)."""
        return self._url(self.db_cafe_user, self.db_cafe_pass)

    @property
    def migrations_url(self) -> URL:
        """Migrations (Dia 2). Para o Alembic: .render_as_string(hide_password=False)."""
        return self._url(self.db_user, self.db_pass)


settings = Settings()
