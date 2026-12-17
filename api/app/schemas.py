import uuid

from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator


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
