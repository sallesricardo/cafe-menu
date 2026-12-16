from fastapi import APIRouter
from sqlalchemy import select

from app.models import Category
from app.schemas import CategoryOut
from app.tenancy import TenantSession

router = APIRouter(prefix="/t/{slug}", tags=["cardápio público"])


@router.get("/categories", response_model=list[CategoryOut])
async def list_categories(session: TenantSession):
    # Sem WHERE tenant_id: quem filtra é o RLS, a partir do contexto da transação.
    result = await session.scalars(select(Category).order_by(Category.position, Category.name))
    return result.all()
