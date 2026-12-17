from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import COOKIE_NAME, CurrentUser
from app.config import settings
from app.db import get_session
from app.models import Membership, Tenant, User
from app.schemas import LoginIn, MembershipOut, MeOut, RegisterIn, RegisterOut, UserOut
from app.security import (
    DUMMY_HASH,
    create_access_token,
    hash_password,
    needs_rehash,
    verify_password,
)
from app.services.tenants import create_tenant
from app.tenancy import bind_user

router = APIRouter(prefix="/auth", tags=["autenticação"])

Session = Annotated[AsyncSession, Depends(get_session)]  # sem tenant: users é tabela global

_COOKIE_ATTRS = {"httponly": True, "samesite": "lax", "path": "/"}


def _normalize(email: str) -> str:
    return email.strip().lower()


@router.post("/register", response_model=RegisterOut, status_code=201)
async def register(body: RegisterIn, session: Session):
    email = _normalize(body.email)
    taken = await session.scalar(select(User.id).where(func.lower(User.email) == email))
    if taken is not None:
        raise HTTPException(status_code=409, detail="E-mail já cadastrado")

    user = User(
        email=email,
        password_hash=await hash_password(body.password),
        full_name=body.full_name,
    )
    session.add(user)
    try:
        await session.flush()
    except IntegrityError:  # duas inscrições simultâneas com o mesmo e-mail
        raise HTTPException(status_code=409, detail="E-mail já cadastrado") from None

    tenant_out = None
    if body.cafe_name:
        # mesma transação: se a cafeteria falhar (slug em uso, reservado...), o usuário também não é criado
        await bind_user(session, user.id)
        tenant, membership = await create_tenant(
            session, user_id=user.id, name=body.cafe_name.strip(), slug=body.cafe_slug
        )
        tenant_out = MembershipOut(
            tenant_id=tenant.id, slug=tenant.slug, name=tenant.name, role=membership.role
        )
    return RegisterOut(id=user.id, email=user.email, full_name=user.full_name, tenant=tenant_out)


@router.post("/login", response_model=UserOut)
async def login(body: LoginIn, response: Response, session: Session):
    user = await session.scalar(
        select(User).where(func.lower(User.email) == _normalize(body.email))
    )

    # Sempre verifica um hash (o descartável, se o e-mail não existe) e responde igual nos
    # dois casos: nem a mensagem nem o tempo mostram se o e-mail tem conta.
    stored = user.password_hash if user and user.password_hash else DUMMY_HASH
    password_ok = await verify_password(stored, body.password)
    if not (user and user.is_active and user.password_hash and password_ok):
        raise HTTPException(status_code=401, detail="E-mail ou senha inválidos")

    if needs_rehash(user.password_hash):  # parâmetros do argon2 mudaram desde o cadastro
        user.password_hash = await hash_password(body.password)

    response.set_cookie(
        COOKIE_NAME,
        create_access_token(user.id),
        max_age=settings.access_token_minutes * 60,
        secure=settings.cookie_secure,
        **_COOKIE_ATTRS,
    )
    return user


@router.post("/logout", status_code=204)
async def logout(response: Response):
    response.delete_cookie(COOKIE_NAME, secure=settings.cookie_secure, **_COOKIE_ATTRS)


@router.get("/me", response_model=MeOut)
async def me(auth: CurrentUser):
    # O RLS de memberships já limitaria a este usuário; o filtro explícito deixa claro que a
    # pergunta é "os meus vínculos" mesmo se um dia houver contexto de tenant na sessão.
    rows = await auth.session.execute(
        select(Membership.role, Tenant.id, Tenant.slug, Tenant.name)
        .join(Tenant, Tenant.id == Membership.tenant_id)
        .where(Membership.user_id == auth.user.id)
        .order_by(Tenant.name)
    )
    memberships = [
        MembershipOut(tenant_id=r.id, slug=r.slug, name=r.name, role=r.role) for r in rows
    ]
    return MeOut(
        id=auth.user.id,
        email=auth.user.email,
        full_name=auth.user.full_name,
        memberships=memberships,
    )
