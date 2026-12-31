import uuid
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    computed_field,
    field_validator,
    model_validator,
)

from app.config import settings
from app.models import MAX_PRICE_CENTS
from app.storage import public_url


class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    position: int


SLUG_PATTERN = r"^[a-z0-9]+(-[a-z0-9]+)*$"


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str | None = Field(default=None, max_length=120)
    # opcional: cria a primeira cafeteria junto com a conta
    cafe_name: str | None = Field(default=None, min_length=2, max_length=80)
    cafe_slug: str | None = Field(default=None, min_length=3, max_length=63, pattern=SLUG_PATTERN)

    @model_validator(mode="after")
    def _slug_needs_name(self) -> "RegisterIn":
        if self.cafe_slug and not self.cafe_name:
            raise ValueError("cafe_slug exige cafe_name")
        return self


class TenantCreateIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=2, max_length=80)
    slug: str | None = Field(default=None, min_length=3, max_length=63, pattern=SLUG_PATTERN)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    full_name: str | None


class MembershipOut(BaseModel):
    tenant_id: uuid.UUID
    slug: str
    name: str
    role: str


class RegisterOut(UserOut):
    tenant: MembershipOut | None = None  # preenchido quando o cadastro criou uma cafeteria


class MeOut(UserOut):
    memberships: list[MembershipOut]


class CategoryCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=60)


class CategoryUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=60)


class CategoryOrderIn(BaseModel):
    ids: list[uuid.UUID]  # todas as categorias da cafeteria, na ordem desejada


# Preço em centavos, inteiro estrito: "12" ou 12.5 não passam (evita erros de arredondamento)
PriceCents = Annotated[int, Field(strict=True, ge=0, le=MAX_PRICE_CENTS)]


def _no_nulls(model: BaseModel, fields: tuple[str, ...]) -> None:
    for field in fields:
        if field in model.model_fields_set and getattr(model, field) is None:
            raise ValueError(f"{field} não pode ser nulo")


class OptionCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    kind: Literal["size", "addon"]  # size: escolhe um; addon: escolhe vários
    name: str = Field(min_length=1, max_length=60)
    price_cents: PriceCents = 0  # valor SOMADO ao preço do item


class OptionUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=60)
    price_cents: PriceCents | None = None

    @model_validator(mode="after")
    def _check(self) -> "OptionUpdate":
        _no_nulls(self, ("name", "price_cents"))
        return self


class OptionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    kind: str
    name: str
    price_cents: int
    position: int


class ItemCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    category_id: uuid.UUID
    name: str = Field(min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=500)
    price_cents: PriceCents
    available: bool = True
    featured: bool = False

    @field_validator("description")
    @classmethod
    def _blank_description_is_none(cls, v: str | None) -> str | None:
        return v or None


class ItemUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    category_id: uuid.UUID | None = None  # mover para outra categoria
    name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=500)  # null limpa a descrição
    price_cents: PriceCents | None = None
    available: bool | None = None
    featured: bool | None = None

    @field_validator("description")
    @classmethod
    def _blank_description_is_none(cls, v: str | None) -> str | None:
        return v or None

    @model_validator(mode="after")
    def _check(self) -> "ItemUpdate":
        _no_nulls(self, ("category_id", "name", "price_cents", "available", "featured"))
        return self


class ItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    category_id: uuid.UUID
    name: str
    description: str | None
    price_cents: int
    position: int
    available: bool
    featured: bool
    options: list[OptionOut]
    image_key: str | None = Field(default=None, exclude=True)  # interno: a API expõe só a URL

    @computed_field
    @property
    def image_url(self) -> str | None:
        return public_url(self.image_key) if self.image_key else None


class ItemOrderIn(BaseModel):
    ids: list[uuid.UUID]  # todos os itens da categoria, na ordem desejada


# ---- formato de erro (descrito no OpenAPI para o cliente tipado do frontend)
class ErrorFieldOut(BaseModel):
    field: str  # onde: "body.email", "query.limit", "path.item_id"
    code: str
    message: str


class ErrorBody(BaseModel):
    code: str  # estável: o frontend decide pelo código, não pelo texto
    message: str
    request_id: str
    fields: list[ErrorFieldOut] | None = None  # só nos erros de validação (422)


class ErrorResponse(BaseModel):
    error: ErrorBody


class ImageUploadIn(BaseModel):
    content_type: Literal["image/jpeg", "image/png", "image/webp"]
    size: int = Field(gt=0, le=settings.max_image_bytes)


class ImageUploadOut(BaseModel):
    key: str
    url: str  # enviar o arquivo com PUT para cá
    headers: dict[str, str]
    expires_in: int


class ImageConfirmIn(BaseModel):
    # só caracteres de chave gerada pela API: nada de "..", barras duplas ou espaços chega ao armazenamento
    key: str = Field(max_length=200, pattern=r"^[A-Za-z0-9/._-]+$")


HEX_COLOR_PATTERN = r"^#[0-9a-fA-F]{6}$"


class BrandingIn(BaseModel):
    """Cor principal da cafeteria. Enviar `null` volta ao padrão do sistema."""

    primary_color: str | None = Field(default=None, pattern=HEX_COLOR_PATTERN)

    @field_validator("primary_color")
    @classmethod
    def _lowercase(cls, value: str | None) -> str | None:
        return value.lower() if value else None


class BrandingOut(BaseModel):
    """Aparência pública: cor e URLs de logo e capa (None quando não há imagem)."""

    primary_color: str | None
    logo_url: str | None
    cover_url: str | None


class MenuItemOut(BaseModel):
    """Item do cardápio público: sem id interno de categoria, sem campos de administração."""

    id: uuid.UUID
    name: str
    description: str | None
    price_cents: int
    available: bool
    featured: bool
    options: list[OptionOut]
    image_url: str | None

    @staticmethod
    def image_url_for(key: str | None) -> str | None:
        return public_url(key) if key else None


class MenuCategoryOut(BaseModel):
    id: uuid.UUID
    name: str
    items: list[MenuItemOut]


class MenuOut(BaseModel):
    cafe: str  # nome da cafeteria
    slug: str
    theme: BrandingOut
    categories: list[MenuCategoryOut]
