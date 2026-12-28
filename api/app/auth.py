"""Usuário autenticado a partir do cookie de acesso."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.db import get_sessionmaker
from app.errors import AppError
from app.models import User
from app.security import decode_access_token
from app.tenancy import bind_user

COOKIE_NAME = "access_token"


@dataclass
class AuthContext:
    session: AsyncSession  # já com app.user_id definido (RLS de memberships)
    user: User


async def auth_context(
    request: Request,
    sessionmaker: async_sessionmaker[AsyncSession] = Depends(get_sessionmaker),
) -> AsyncIterator[AuthContext]:
    token = request.cookies.get(COOKIE_NAME)
    user_id = decode_access_token(token) if token else None
    if user_id is None:
        raise AppError(401, "unauthenticated", "Não autenticado")

    async with sessionmaker() as session:
        user = await session.get(User, user_id)  # users é global (sem RLS)
        if user is None or not user.is_active:
            raise AppError(401, "unauthenticated", "Não autenticado")
        await bind_user(session, user.id)
        yield AuthContext(session=session, user=user)
        await session.commit()
        slug = session.info.pop("menu_changed_slug", None)
        if slug:  # só agora os dados estão salvos: é seguro avisar o frontend
            from app.main import background_tasks
            from app.services.revalidate import schedule_menu_revalidation

            schedule_menu_revalidation(background_tasks, slug)


CurrentUser = Annotated[AuthContext, Depends(auth_context)]
