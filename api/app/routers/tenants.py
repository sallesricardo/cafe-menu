from fastapi import APIRouter

from app.auth import CurrentUser
from app.schemas import MembershipOut, TenantCreateIn
from app.services.tenants import create_tenant

router = APIRouter(prefix="/tenants", tags=["cafeterias"])


@router.post("", response_model=MembershipOut, status_code=201)
async def create(body: TenantCreateIn, auth: CurrentUser):
    """Cria uma cafeteria para o usuário logado, que passa a ser o dono."""
    tenant, membership = await create_tenant(
        auth.session, user_id=auth.user.id, name=body.name, slug=body.slug
    )
    return MembershipOut(
        tenant_id=tenant.id, slug=tenant.slug, name=tenant.name, role=membership.role
    )
