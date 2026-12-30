from typing import Annotated

from fastapi import Depends, FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.errors import install_error_handlers, request_id_middleware
from app.routers import (
    admin_branding,
    admin_categories,
    admin_items,
    admin_qrcode,
    auth,
    public,
    tenants,
)
from app.schemas import ErrorResponse

background_tasks: set = set()  # referências às revalidações em andamento

app = FastAPI(
    title="Cafe Menu API",
    version="0.1.0",
    # Todo erro da API usa o mesmo envelope (app/errors.py); declarar aqui o descreve no OpenAPI
    # e substitui o HTTPValidationError que o FastAPI usaria no 422.
    responses={
        422: {"model": ErrorResponse, "description": "Dados inválidos (veja `error.fields`)"},
        "default": {"model": ErrorResponse, "description": "Qualquer outro erro"},
    },
)
install_error_handlers(app)
app.middleware("http")(request_id_middleware)
app.include_router(auth.router)
app.include_router(tenants.router)
app.include_router(admin_categories.router)
app.include_router(admin_items.router)
app.include_router(admin_branding.router)
app.include_router(admin_qrcode.router)
app.include_router(public.router)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/health/db")
async def health_db(session: Annotated[AsyncSession, Depends(get_session)]) -> dict:
    """Confere a conexão e garante que o papel da API NÃO ignora RLS."""
    row = (
        await session.execute(
            text(
                "SELECT current_user AS role, r.rolsuper, r.rolbypassrls "
                "FROM pg_roles r WHERE r.rolname = current_user"
            )
        )
    ).one()
    return {"role": row.role, "superuser": row.rolsuper, "bypass_rls": row.rolbypassrls}
