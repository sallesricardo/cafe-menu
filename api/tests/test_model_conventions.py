"""Convenções do modelo que a aplicação depende. Estes testes falham se alguém as desfizer."""

import uuid

import pytest
from sqlalchemy.exc import InvalidRequestError

from app.models import Membership, Role, Tenant, User
from app.models.base import Base


async def test_access_to_an_unloaded_relationship_fails_loudly(session):
    """Com AsyncSession não há lazy-load: `lazy="raise"` transforma o acesso implícito em erro claro,
    em vez de uma exceção confusa do greenlet."""
    tenant = Tenant(slug=f"conv-{uuid.uuid4().hex[:8]}", name="Conv")
    user = User(email=f"conv-{uuid.uuid4().hex[:8]}@example.com")
    session.add_all([tenant, user])
    await session.flush()
    membership = Membership(tenant_id=tenant.id, user_id=user.id, role=Role.STAFF)
    session.add(membership)
    await session.flush()

    session.expire(membership)  # descarta o que está carregado
    with pytest.raises(InvalidRequestError, match="lazy"):
        _ = membership.tenant


def test_relationships_that_must_not_lazy_load_are_marked():
    for model, name in [(Membership, "tenant"), (Membership, "user")]:
        rel = model.__mapper__.relationships[name]
        assert rel.lazy == "raise", f"{model.__name__}.{name} deveria ser lazy='raise'"


def test_timestamps_are_timezone_aware():
    from sqlalchemy import DateTime

    assert isinstance(Base.type_annotation_map[__import__("datetime").datetime], DateTime)
    assert Base.type_annotation_map[__import__("datetime").datetime].timezone is True
