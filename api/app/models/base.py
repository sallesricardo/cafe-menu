import uuid
from datetime import datetime
from typing import ClassVar

from sqlalchemy import DateTime, ForeignKey, MetaData, func, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# Nomes previsíveis para constraints e índices: migrations limpas e fáceis de revisar.
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata: ClassVar[MetaData] = MetaData(naming_convention=NAMING_CONVENTION)
    # todo datetime vira timestamptz (sempre UTC no banco)
    type_annotation_map: ClassVar[dict] = {datetime: DateTime(timezone=True)}
    # Em async não há lazy-load: traz created_at/updated_at gerados pelo banco via RETURNING.
    __mapper_args__: ClassVar[dict] = {"eager_defaults": True}


class UUIDPrimaryKey:
    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )


class Timestamps:
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class TenantOwned:
    """Tabela que pertence a um tenant. Toda tabela com este mixin PRECISA de RLS
    (ver migration 0002 e tests/test_rls.py, que falha se alguma ficar sem).

    O default vem do contexto da transação (app.tenant_id), então o INSERT pode omitir
    tenant_id; a policy WITH CHECK garante que ele nunca seja de outro tenant.
    """

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"),
        server_default=text("app_tenant_id()"),
    )
