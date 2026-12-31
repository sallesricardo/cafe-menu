from fastapi import APIRouter
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models import Category, Item, Tenant
from app.schemas import CategoryOut, MenuCategoryOut, MenuItemOut, MenuOut
from app.services.branding import branding_of
from app.tenancy import TenantSession

router = APIRouter(prefix="/t/{slug}", tags=["cardápio público"])


@router.get("/categories", response_model=list[CategoryOut])
async def list_categories(session: TenantSession):
    # Sem WHERE tenant_id: quem filtra é o RLS, a partir do contexto da transação.
    result = await session.scalars(select(Category).order_by(Category.position, Category.name))
    return result.all()


@router.get("/menu", response_model=MenuOut)
async def get_menu(session: TenantSession, slug: str):
    """Cardápio inteiro em uma resposta: categorias, itens, opções e imagens, na ordem de exibição."""
    categories = (
        await session.scalars(select(Category).order_by(Category.position, Category.name))
    ).all()
    items = (
        await session.scalars(
            select(Item)
            .options(selectinload(Item.options))
            .order_by(Item.position, Item.name, Item.id)
        )
    ).all()
    # `tenants` é tabela global (sem RLS): filtra pelo slug, senão pegaria a marca de qualquer cafeteria
    tenant = await session.scalar(select(Tenant).where(Tenant.slug == slug.lower()))
    by_category: dict = {}
    for item in items:
        by_category.setdefault(item.category_id, []).append(item)

    def menu_item(item: Item) -> MenuItemOut:
        return MenuItemOut(
            id=item.id,
            name=item.name,
            description=item.description,
            price_cents=item.price_cents,
            available=item.available,
            featured=item.featured,
            options=item.options,
            image_url=MenuItemOut.image_url_for(item.image_key),
        )

    return MenuOut(
        cafe=tenant.name,
        theme=branding_of(tenant),
        slug=slug.lower(),
        categories=[
            MenuCategoryOut(
                id=c.id, name=c.name, items=[menu_item(i) for i in by_category.get(c.id, [])]
            )
            for c in categories
        ],
    )
