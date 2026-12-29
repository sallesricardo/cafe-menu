"""Aparência de uma cafeteria: monta o que é público a partir da linha do tenant."""

from app.models import Tenant
from app.schemas import BrandingOut
from app.storage import public_url


def branding_of(tenant: Tenant) -> BrandingOut:
    return BrandingOut(
        primary_color=tenant.theme_color,
        logo_url=public_url(tenant.logo_key) if tenant.logo_key else None,
        cover_url=public_url(tenant.cover_key) if tenant.cover_key else None,
    )
