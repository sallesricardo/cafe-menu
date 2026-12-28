import pytest
from pydantic import ValidationError

from app.config import Settings
from app.db import SessionLocal, get_sessionmaker

STRONG = "x" * 48


def settings(**kwargs) -> Settings:
    return Settings(_env_file=None, **kwargs)  # ignora o .env: o teste não depende da máquina


def test_dev_accepts_the_default_insecure_secret():
    s = settings()
    assert s.environment == "dev" and s.jwt_secret.startswith("dev-only")


@pytest.mark.parametrize(
    ("kwargs", "message"),
    [
        ({"environment": "prod"}, "JWT_SECRET"),  # segredo padrão
        ({"environment": "prod", "jwt_secret": "curto", "cookie_secure": True}, "JWT_SECRET"),
        (
            {"environment": "prod", "jwt_secret": "dev-only-" + "x" * 40, "cookie_secure": True},
            "JWT_SECRET",
        ),
        ({"environment": "prod", "jwt_secret": STRONG, "cookie_secure": False}, "COOKIE_SECURE"),
    ],
    ids=["segredo-padrao", "segredo-curto", "prefixo-dev-only", "cookie-sem-secure"],
)
def test_production_refuses_unsafe_settings(kwargs, message):
    with pytest.raises(ValidationError, match=message):
        settings(**kwargs)


def test_production_accepts_strong_secret_and_secure_cookie():
    s = settings(
        environment="prod", jwt_secret=STRONG, cookie_secure=True, s3_secret_key="outro-segredo"
    )
    assert s.environment == "prod"


def test_database_urls_escape_special_characters_in_passwords():
    s = settings(
        db_cafe_pass="p@ss:w/rd'1", db_pass="out@ra", db_host="db", db_port=6543, db_data="cafe"
    )

    api = s.database_url.render_as_string(hide_password=False)
    migrations = s.migrations_url.render_as_string(hide_password=False)

    assert api == "postgresql+asyncpg://cafe_app:p%40ss%3Aw%2Frd%271@db:6543/cafe"
    assert migrations == "postgresql+asyncpg://postgres:out%40ra@db:6543/cafe"
    assert s.database_url.username != s.migrations_url.username  # papéis diferentes


def test_default_sessionmaker_is_the_module_level_one():
    assert get_sessionmaker() is SessionLocal


def test_production_refuses_the_default_storage_secret():
    with pytest.raises(ValidationError, match="S3_SECRET_KEY"):
        settings(environment="prod", jwt_secret=STRONG, cookie_secure=True)
