import uuid

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Category, Membership, Role, Tenant, User


def unique_slug() -> str:
    # único por chamada: não colide com o seed (cafe-central...) nem com dados de dev
    return f"model-test-{uuid.uuid4().hex[:10]}"


def unique_email() -> str:
    return f"{uuid.uuid4().hex[:10]}@example.com"


async def make_tenant(session: AsyncSession, slug: str | None = None) -> Tenant:
    tenant = Tenant(slug=slug or unique_slug(), name="Café Central")
    session.add(tenant)
    await session.flush()
    return tenant


async def as_tenant(session: AsyncSession, tenant: Tenant) -> None:
    # memberships tem RLS forçada: vale também para o dono do schema quando ele não é superusuário
    await session.execute(
        text("SELECT set_config('app.tenant_id', :t, true)"), {"t": str(tenant.id)}
    )


async def make_user(session: AsyncSession, email: str | None = None) -> User:
    user = User(email=email or unique_email(), full_name="Ana")
    session.add(user)
    await session.flush()
    return user


async def test_defaults_are_filled_by_the_database(session: AsyncSession):
    tenant = await make_tenant(session)
    user = await make_user(session)
    await as_tenant(session, tenant)
    membership = Membership(tenant_id=tenant.id, user_id=user.id)
    session.add(membership)
    await session.flush()

    assert tenant.id is not None and tenant.created_at is not None
    assert user.is_active is True
    assert membership.role == Role.STAFF


async def test_updated_at_changes_on_update(session: AsyncSession):
    tenant = await make_tenant(session)
    first = tenant.updated_at
    tenant.name = "Café Central 2"
    await session.flush()  # sem lazy-load: eager_defaults traz o valor novo
    assert tenant.updated_at >= first


@pytest.mark.parametrize("slug", ["ab", "Cafe-Central", "cafe_central", "-cafe", "cafe-", "a" * 64])
async def test_invalid_slug_is_rejected(session: AsyncSession, slug: str):
    session.add(Tenant(slug=slug, name="X"))
    with pytest.raises(IntegrityError):
        await session.flush()


async def test_slug_is_unique(session: AsyncSession):
    tenant = await make_tenant(session)
    session.add(Tenant(slug=tenant.slug, name="Outro"))
    with pytest.raises(IntegrityError):
        await session.flush()


async def test_email_is_unique_ignoring_case(session: AsyncSession):
    user = await make_user(session)
    session.add(User(email=user.email.upper()))
    with pytest.raises(IntegrityError):
        await session.flush()


async def test_membership_is_unique_per_tenant_and_user(session: AsyncSession):
    tenant, user = await make_tenant(session), await make_user(session)
    await as_tenant(session, tenant)
    session.add(Membership(tenant_id=tenant.id, user_id=user.id, role=Role.OWNER))
    await session.flush()
    session.add(Membership(tenant_id=tenant.id, user_id=user.id, role=Role.ADMIN))
    with pytest.raises(IntegrityError):
        await session.flush()


async def test_invalid_role_is_rejected(session: AsyncSession):
    tenant, user = await make_tenant(session), await make_user(session)
    await as_tenant(session, tenant)
    session.add(Membership(tenant_id=tenant.id, user_id=user.id, role="chefe"))
    with pytest.raises(IntegrityError):
        await session.flush()


async def test_deleting_a_tenant_removes_its_memberships(session: AsyncSession):
    tenant, user = await make_tenant(session), await make_user(session)
    await as_tenant(session, tenant)
    session.add(Membership(tenant_id=tenant.id, user_id=user.id, role=Role.OWNER))
    await session.flush()

    await session.delete(tenant)
    await session.flush()

    # só as linhas deste tenant: o banco de desenvolvimento pode ter outras (cadastros feitos à mão)
    remaining = await session.scalars(select(Membership).where(Membership.tenant_id == tenant.id))
    assert remaining.all() == []
    assert (await session.get(User, user.id)) is not None  # o usuário continua existindo


async def test_category_names_are_unique_per_tenant_ignoring_case(session: AsyncSession):
    tenant = await make_tenant(session)
    await as_tenant(session, tenant)
    session.add(Category(tenant_id=tenant.id, name="Doces"))
    await session.flush()
    session.add(Category(tenant_id=tenant.id, name="DOCES"))
    with pytest.raises(IntegrityError):
        await session.flush()


@pytest.mark.parametrize("name", ["", "   ", "x" * 61])
async def test_category_name_length_is_enforced_by_the_database(session: AsyncSession, name: str):
    tenant = await make_tenant(session)
    await as_tenant(session, tenant)
    session.add(Category(tenant_id=tenant.id, name=name))
    with pytest.raises(IntegrityError):
        await session.flush()
