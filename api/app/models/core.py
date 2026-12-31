import uuid
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    UniqueConstraint,
    case,
    func,
)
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
        CheckConstraint(
            r"theme_color IS NULL OR theme_color ~ '^#[0-9a-f]{6}$'",
            name="theme_color_format",
        ),
    )

    slug: Mapped[str] = mapped_column(unique=True)
    name: Mapped[str]
    # Marca da cafeteria (Dia 18): cor principal em #rrggbb, e chaves de logo e capa no armazenamento
    theme_color: Mapped[str | None]
    logo_key: Mapped[str | None]
    cover_key: Mapped[str | None]

    memberships: Mapped[list["Membership"]] = relationship(
        back_populates="tenant", passive_deletes=True, lazy="raise"
    )


class User(UUIDPrimaryKey, Timestamps, Base):
    """Pessoa com login. Tabela global: um usuário pode pertencer a vários tenants."""

    __tablename__ = "users"

    email: Mapped[str]
    password_hash: Mapped[str | None]  # preenchido no Dia 6 (auth)
    full_name: Mapped[str | None]
    is_active: Mapped[bool] = mapped_column(default=True, server_default="true")

    memberships: Mapped[list["Membership"]] = relationship(
        back_populates="user", passive_deletes=True, lazy="raise"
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

    tenant: Mapped[Tenant] = relationship(back_populates="memberships", lazy="raise")
    user: Mapped[User] = relationship(back_populates="memberships", lazy="raise")


class Category(UUIDPrimaryKey, Timestamps, TenantOwned, Base):
    """Categoria do cardápio (Café, Doces...). Primeira tabela com RLS por tenant."""

    __tablename__ = "categories"
    __table_args__ = (
        CheckConstraint("char_length(btrim(name)) BETWEEN 1 AND 60", name="name_length"),
        # alvo das chaves estrangeiras compostas de items: garante que item e categoria são do mesmo tenant
        UniqueConstraint("tenant_id", "id", name="uq_categories_tenant_id_id"),
    )

    name: Mapped[str]
    position: Mapped[int] = mapped_column(default=0, server_default="0")


# nome único por cafeteria sem diferenciar maiúsculas ("Doces" e "doces" são a mesma categoria)
Index("uq_categories_tenant_name_lower", Category.tenant_id, func.lower(Category.name), unique=True)


class OptionKind(StrEnum):
    SIZE = "size"  # o cliente escolhe no máximo um; o preço da opção é somado ao do item
    ADDON = "addon"  # o cliente escolhe quantos quiser; cada preço é somado


MAX_PRICE_CENTS = 10_000_000  # R$ 100 mil: barreira contra erro de digitação, não regra de negócio


class Item(UUIDPrimaryKey, Timestamps, TenantOwned, Base):
    """Item do cardápio. Preço em centavos (inteiro), sempre na moeda da cafeteria."""

    __tablename__ = "items"
    __table_args__ = (
        # FK composta: o item só pode apontar para uma categoria do MESMO tenant. A checagem de
        # FK ignora o RLS, então sem isto um tenant poderia referenciar a categoria de outro.
        # Sem ON DELETE (NO ACTION): excluir a categoria com itens falha, mas excluir o tenant
        # (que apaga itens e categorias no mesmo comando) funciona.
        ForeignKeyConstraint(
            ["tenant_id", "category_id"],
            ["categories.tenant_id", "categories.id"],
            name="fk_items_category_same_tenant",
        ),
        UniqueConstraint("tenant_id", "id", name="uq_items_tenant_id_id"),
        CheckConstraint("char_length(btrim(name)) BETWEEN 1 AND 80", name="name_length"),
        CheckConstraint(f"price_cents BETWEEN 0 AND {MAX_PRICE_CENTS}", name="price_range"),
        CheckConstraint(
            "description IS NULL OR char_length(description) <= 500", name="description_length"
        ),
    )

    category_id: Mapped[uuid.UUID]
    name: Mapped[str]
    description: Mapped[str | None]
    price_cents: Mapped[int]
    # Disponibilidade (Dia 21): item esgotado continua no cardápio, marcado como indisponível
    available: Mapped[bool] = mapped_column(default=True, server_default="true")
    # Destaque (Dia 21): aparece na seção de destaques do cardápio público
    featured: Mapped[bool] = mapped_column(default=False, server_default="false")
    image_key: Mapped[str | None]  # caminho do objeto no armazenamento (não é a URL)
    position: Mapped[int] = mapped_column(default=0, server_default="0")

    options: Mapped[list["ItemOption"]] = relationship(
        back_populates="item",
        cascade="all, delete-orphan",
        passive_deletes=True,
        # tamanhos antes de adicionais, depois pela posição
        order_by=lambda: (
            case((ItemOption.kind == OptionKind.SIZE.value, 0), else_=1),
            ItemOption.position,
            ItemOption.name,
        ),
    )


# nome único por categoria, sem diferenciar maiúsculas
Index("uq_items_category_name_lower", Item.category_id, func.lower(Item.name), unique=True)


class ItemOption(UUIDPrimaryKey, Timestamps, TenantOwned, Base):
    """Tamanho ou adicional de um item. `price_cents` é o valor somado ao preço do item."""

    __tablename__ = "item_options"
    __table_args__ = (
        ForeignKeyConstraint(
            ["tenant_id", "item_id"],
            ["items.tenant_id", "items.id"],
            ondelete="CASCADE",
            name="fk_item_options_item_same_tenant",
        ),
        CheckConstraint("kind IN ('size', 'addon')", name="kind_valid"),
        CheckConstraint("char_length(btrim(name)) BETWEEN 1 AND 60", name="name_length"),
        CheckConstraint(f"price_cents BETWEEN 0 AND {MAX_PRICE_CENTS}", name="price_range"),
    )

    item_id: Mapped[uuid.UUID]
    kind: Mapped[str]
    name: Mapped[str]
    price_cents: Mapped[int] = mapped_column(default=0, server_default="0")
    position: Mapped[int] = mapped_column(default=0, server_default="0")

    item: Mapped[Item] = relationship(back_populates="options", lazy="raise")


Index(
    "uq_item_options_item_kind_name_lower",
    ItemOption.item_id,
    ItemOption.kind,
    func.lower(ItemOption.name),
    unique=True,
)
