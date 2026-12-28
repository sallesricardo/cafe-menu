import uuid

from fastapi import APIRouter, Response
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.access import Manager, Member, menu_changed
from app.errors import AppError
from app.models import Category
from app.schemas import CategoryCreate, CategoryOrderIn, CategoryOut, CategoryUpdate

router = APIRouter(prefix="/admin/{slug}/categories", tags=["painel: categorias"])

# Nenhuma consulta aqui filtra por tenant: o RLS, com o contexto definido por app/access.py,
# só deixa passar as linhas da cafeteria da URL. Um id de outra cafeteria simplesmente não existe.


async def _get_or_404(session, category_id: uuid.UUID) -> Category:
    category = await session.get(Category, category_id)
    if category is None:
        raise AppError(404, "category_not_found", "Categoria não encontrada")
    return category


@router.get("", response_model=list[CategoryOut])
async def list_categories(access: Member):
    result = await access.session.scalars(
        select(Category).order_by(Category.position, Category.name)
    )
    return result.all()


@router.post("", response_model=CategoryOut, status_code=201)
async def create_category(body: CategoryCreate, access: Manager):
    # entra no fim da lista; a ordem muda por PUT /order
    next_position = await access.session.scalar(
        select(func.coalesce(func.max(Category.position), -1) + 1)
    )
    category = Category(name=body.name, position=next_position)
    access.session.add(category)
    try:
        await access.session.flush()
    except IntegrityError:
        raise AppError(
            409, "category_name_taken", "Já existe uma categoria com esse nome"
        ) from None
    await menu_changed(access)
    return category


@router.put("/order", response_model=list[CategoryOut])
async def reorder_categories(body: CategoryOrderIn, access: Manager):
    """Define a ordem de exibição: recebe TODOS os ids da cafeteria, na ordem desejada."""
    # FOR UPDATE: duas reordenações simultâneas não se misturam
    rows = await access.session.scalars(select(Category).with_for_update())
    by_id = {c.id: c for c in rows}
    if len(body.ids) != len(set(body.ids)) or set(body.ids) != set(by_id):
        raise AppError(
            422,
            "invalid_order",
            "A lista deve conter exatamente todas as categorias da cafeteria, sem repetição",
        )
    for position, category_id in enumerate(body.ids):
        by_id[category_id].position = position
    await access.session.flush()
    await menu_changed(access)
    return [by_id[i] for i in body.ids]


@router.patch("/{category_id}", response_model=CategoryOut)
async def rename_category(category_id: uuid.UUID, body: CategoryUpdate, access: Manager):
    category = await _get_or_404(access.session, category_id)
    category.name = body.name
    try:
        await access.session.flush()
    except IntegrityError:
        raise AppError(
            409, "category_name_taken", "Já existe uma categoria com esse nome"
        ) from None
    await menu_changed(access)
    return category


@router.delete("/{category_id}", status_code=204)
async def delete_category(category_id: uuid.UUID, access: Manager):
    category = await _get_or_404(access.session, category_id)
    await access.session.delete(category)
    try:
        await access.session.flush()
    except IntegrityError:  # a FK composta de items impede apagar categoria que ainda tem itens
        raise AppError(
            409, "category_not_empty", "A categoria ainda tem itens: mova ou exclua os itens antes"
        ) from None
    await menu_changed(access)
    return Response(status_code=204)
