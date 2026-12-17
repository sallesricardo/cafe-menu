import uuid
from enum import StrEnum

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TenantOwned, Timestamps, UUIDPrimaryKey


class Role(StrEnum):
    OWNER = "owner"
    ADMIN = "admin"
    STAFF = "staff"


class Tenant(UUIDPrimaryKey, Timestamps, Base):
    """Uma cafeteria. Tabela global (sem RLS): a API resolve o tenant pelo slug."""

    __tablename__ = "tenants"
    __table_args__ = (
        # compatível com subdomínio: minúsculas, números e hífens, 3 a 63 caracteres
        CheckConstraint(
            r"slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 3 AND 63",
            name="slug_format",
        ),
    )

    slug: Mapped[str] = mapped_column(unique=True)
    name: Mapped[str]

    memberships: Mapped[list["Membership"]] = relationship(
        back_populates="tenant", passive_deletes=True
    )


class User(UUIDPrimaryKey, Timestamps, Base):
    """Pessoa com login. Tabela global: um usuário pode pertencer a vários tenants."""

    __tablename__ = "users"

    email: Mapped[str]
    password_hash: Mapped[str | None]  # preenchido no Dia 6 (auth)
    full_name: Mapped[str | None]
    is_active: Mapped[bool] = mapped_column(default=True, server_default="true")

    memberships: Mapped[list["Membership"]] = relationship(
        back_populates="user", passive_deletes=True
    )


# e-mail único sem diferenciar maiúsculas de minúsculas (sem precisar de citext)
Index("uq_users_email_lower", func.lower(User.email), unique=True)


class Membership(UUIDPrimaryKey, Timestamps, Base):
    """Vínculo usuário ↔ tenant com um papel. Ganha RLS no Dia 3."""

    __tablename__ = "memberships"
    __table_args__ = (
        UniqueConstraint("tenant_id", "user_id", name="uq_memberships_tenant_user"),
        CheckConstraint(
            "role IN ('owner', 'admin', 'staff')",
            name="role_valid",
        ),
    )

    tenant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("tenants.id", ondelete="CASCADE"))
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    role: Mapped[str] = mapped_column(default=Role.STAFF.value, server_default=Role.STAFF.value)

    tenant: Mapped[Tenant] = relationship(back_populates="memberships")
    user: Mapped[User] = relationship(back_populates="memberships")


class Category(UUIDPrimaryKey, Timestamps, TenantOwned, Base):
    """Categoria do cardápio (Café, Doces...). Primeira tabela com RLS por tenant."""

    __tablename__ = "categories"
    __table_args__ = (
        CheckConstraint("char_length(btrim(name)) BETWEEN 1 AND 60", name="name_length"),
    )

    name: Mapped[str]
    position: Mapped[int] = mapped_column(default=0, server_default="0")


# nome único por cafeteria sem diferenciar maiúsculas ("Doces" e "doces" são a mesma categoria)
Index("uq_categories_tenant_name_lower", Category.tenant_id, func.lower(Category.name), unique=True)
