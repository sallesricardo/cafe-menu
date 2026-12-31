import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.access import Manager, Member, menu_changed
from app.errors import AppError
from app.models import Category, Item, ItemOption
from app.pagination import Page, Pagination
from app.schemas import (
    ImageConfirmIn,
    ImageUploadIn,
    ImageUploadOut,
    ItemCreate,
    ItemOrderIn,
    ItemOut,
    ItemUpdate,
    OptionCreate,
    OptionOut,
    OptionUpdate,
)
from app.services import images
from app.storage import UPLOAD_EXPIRES_SECONDS, Storage, get_storage

StorageDep = Annotated[Storage, Depends(get_storage)]

router = APIRouter(prefix="/admin/{slug}", tags=["painel: itens"])

MAX_OPTIONS_PER_ITEM = 30

# Como no restante do painel, nenhuma consulta filtra por tenant: o RLS, com o contexto definido
# por app/access.py, faz isso. Id de outra cafeteria simplesmente não existe aqui (404).


def _items():
    return select(Item).options(selectinload(Item.options))


async def _category_or_404(session: AsyncSession, category_id: uuid.UUID) -> Category:
    category = await session.get(Category, category_id)
    if category is None:
        raise AppError(404, "category_not_found", "Categoria não encontrada")
    return category


async def _item_or_404(session: AsyncSession, item_id: uuid.UUID) -> Item:
    item = await session.scalar(_items().where(Item.id == item_id))
    if item is None:
        raise AppError(404, "item_not_found", "Item não encontrado")
    return item


async def _option_or_404(session: AsyncSession, item_id: uuid.UUID, option_id: uuid.UUID):
    option = await session.scalar(
        select(ItemOption).where(ItemOption.id == option_id, ItemOption.item_id == item_id)
    )
    if option is None:
        raise AppError(404, "option_not_found", "Opção não encontrada")
    return option


async def _flush_or_409(session: AsyncSession, code: str, message: str) -> None:
    try:
        await session.flush()
    except IntegrityError:
        raise AppError(409, code, message) from None


async def _next_item_position(session: AsyncSession, category_id: uuid.UUID) -> int:
    return await session.scalar(
        select(func.coalesce(func.max(Item.position), -1) + 1).where(
            Item.category_id == category_id
        )
    )


# ------------------------------------------------------------------ itens


@router.get("/items", response_model=Page[ItemOut])
async def list_items(access: Member, page: Pagination, category_id: uuid.UUID | None = None):
    session = access.session
    filters = [Item.category_id == category_id] if category_id is not None else []

    total = await session.scalar(select(func.count()).select_from(Item).where(*filters))
    rows = await session.scalars(
        _items()
        .join(Category, Category.id == Item.category_id)
        .where(*filters)
        # Item.id no fim: desempate único, para as páginas não repetirem nem perderem itens
        .order_by(Category.position, Category.name, Item.position, Item.name, Item.id)
        .limit(page.limit)
        .offset(page.offset)
    )
    return Page[ItemOut](data=rows.all(), total=total, limit=page.limit, offset=page.offset)


@router.post("/items", response_model=ItemOut, status_code=201)
async def create_item(body: ItemCreate, access: Manager):
    session = access.session
    await _category_or_404(session, body.category_id)
    item = Item(
        category_id=body.category_id,
        name=body.name,
        description=body.description,
        price_cents=body.price_cents,
        available=body.available,
        featured=body.featured,
        position=await _next_item_position(session, body.category_id),
    )
    item.options = []  # coleção vazia já carregada: evita lazy-load ao serializar
    session.add(item)
    await _flush_or_409(
        session, "item_name_taken", "Já existe um item com esse nome nesta categoria"
    )
    await menu_changed(access)
    return item


@router.get("/items/{item_id}", response_model=ItemOut)
async def get_item(item_id: uuid.UUID, access: Member):
    return await _item_or_404(access.session, item_id)


@router.patch("/items/{item_id}", response_model=ItemOut)
async def update_item(item_id: uuid.UUID, body: ItemUpdate, access: Manager):
    session = access.session
    item = await _item_or_404(session, item_id)
    data = body.model_dump(exclude_unset=True)

    new_category = data.get("category_id")
    if new_category is not None and new_category != item.category_id:
        await _category_or_404(session, new_category)
        item.position = await _next_item_position(session, new_category)  # vai para o fim
        item.category_id = new_category
    for field in ("name", "description", "price_cents", "available", "featured"):
        if field in data:
            setattr(item, field, data[field])

    await _flush_or_409(
        session, "item_name_taken", "Já existe um item com esse nome nesta categoria"
    )
    await menu_changed(access)
    return item


@router.delete("/items/{item_id}", status_code=204)
async def delete_item(item_id: uuid.UUID, access: Manager, storage: StorageDep):
    item = await _item_or_404(access.session, item_id)
    image_key = item.image_key
    await access.session.delete(item)  # as opções saem junto
    await access.session.commit()  # só apaga o arquivo depois de o banco confirmar
    await images.discard(storage, image_key)
    await menu_changed(access)
    return Response(status_code=204)


# ------------------------------------------------------------------ imagem


@router.post("/items/{item_id}/image/upload-url", response_model=ImageUploadOut)
async def create_image_upload(
    item_id: uuid.UUID, body: ImageUploadIn, access: Manager, storage: StorageDep
):
    """Passo 1: URL para o navegador enviar o arquivo direto ao armazenamento."""
    item = await _item_or_404(access.session, item_id)
    key = images.new_key(images.item_prefix(access.tenant.id, item.id), body.content_type)
    return ImageUploadOut(
        key=key,
        url=storage.presign_put(key, body.content_type, body.size),
        headers={"Content-Type": body.content_type},
        expires_in=UPLOAD_EXPIRES_SECONDS,
    )


@router.put("/items/{item_id}/image", response_model=ItemOut)
async def confirm_image(
    item_id: uuid.UUID, body: ImageConfirmIn, access: Manager, storage: StorageDep
):
    """Passo 2: confere o arquivo enviado e o associa ao item (a imagem anterior é apagada)."""
    item = await _item_or_404(access.session, item_id)
    await images.check_upload(storage, images.item_prefix(access.tenant.id, item.id), body.key)
    previous = item.image_key
    item.image_key = body.key
    await access.session.flush()
    await access.session.commit()
    if previous != body.key:
        await images.discard(storage, previous)
    await menu_changed(access)
    return item


@router.delete("/items/{item_id}/image", status_code=204)
async def delete_image(item_id: uuid.UUID, access: Manager, storage: StorageDep):
    item = await _item_or_404(access.session, item_id)
    previous, item.image_key = item.image_key, None
    await access.session.commit()
    await images.discard(storage, previous)
    await menu_changed(access)
    return Response(status_code=204)


@router.put("/categories/{category_id}/items/order", response_model=list[ItemOut])
async def reorder_items(category_id: uuid.UUID, body: ItemOrderIn, access: Manager):
    """Ordem dos itens dentro de uma categoria: recebe TODOS os ids dela, na ordem desejada."""
    session = access.session
    await _category_or_404(session, category_id)
    rows = await session.scalars(
        _items().where(Item.category_id == category_id).with_for_update(of=Item)
    )
    by_id = {i.id: i for i in rows}
    if len(body.ids) != len(set(body.ids)) or set(body.ids) != set(by_id):
        raise AppError(
            422,
            "invalid_order",
            "A lista deve conter exatamente todos os itens da categoria, sem repetição",
        )
    for position, item_id in enumerate(body.ids):
        by_id[item_id].position = position
    await session.flush()
    await menu_changed(access)
    return [by_id[i] for i in body.ids]


# ------------------------------------------------------------------ opções (tamanhos e adicionais)


@router.post("/items/{item_id}/options", response_model=OptionOut, status_code=201)
async def add_option(item_id: uuid.UUID, body: OptionCreate, access: Manager):
    session = access.session
    item = await _item_or_404(session, item_id)
    if len(item.options) >= MAX_OPTIONS_PER_ITEM:
        raise AppError(
            409,
            "option_limit_reached",
            f"Limite de {MAX_OPTIONS_PER_ITEM} opções por item atingido",
        )
    same_kind = [o.position for o in item.options if o.kind == body.kind]
    option = ItemOption(
        item_id=item.id,
        kind=body.kind,
        name=body.name,
        price_cents=body.price_cents,
        position=max(same_kind, default=-1) + 1,
    )
    session.add(option)
    await _flush_or_409(
        session, "option_name_taken", "Já existe uma opção com esse nome neste item"
    )
    await menu_changed(access)
    return option


@router.patch("/items/{item_id}/options/{option_id}", response_model=OptionOut)
async def update_option(
    item_id: uuid.UUID, option_id: uuid.UUID, body: OptionUpdate, access: Manager
):
    option = await _option_or_404(access.session, item_id, option_id)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(option, field, value)
    await _flush_or_409(
        access.session, "option_name_taken", "Já existe uma opção com esse nome neste item"
    )
    await menu_changed(access)
    return option


@router.delete("/items/{item_id}/options/{option_id}", status_code=204)
async def delete_option(item_id: uuid.UUID, option_id: uuid.UUID, access: Manager):
    option = await _option_or_404(access.session, item_id, option_id)
    await access.session.delete(option)
    await access.session.flush()
    await menu_changed(access)
    return Response(status_code=204)
