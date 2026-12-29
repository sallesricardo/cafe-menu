from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Response

from app.access import Manager, Member, menu_changed
from app.schemas import BrandingIn, BrandingOut, ImageConfirmIn, ImageUploadIn, ImageUploadOut
from app.services import images
from app.services.branding import branding_of
from app.storage import UPLOAD_EXPIRES_SECONDS, Storage, get_storage

router = APIRouter(prefix="/admin/{slug}/branding", tags=["painel: aparência"])

StorageDep = Annotated[Storage, Depends(get_storage)]
ImageKind = Annotated[Literal["logo", "cover"], Path()]

# Quem gerencia a aparência é o mesmo que gerencia o cardápio (Manager); a equipe só lê (Member).


@router.get("", response_model=BrandingOut)
async def get_branding(access: Member):
    return branding_of(access.tenant)


@router.put("", response_model=BrandingOut)
async def set_color(body: BrandingIn, access: Manager):
    access.tenant.theme_color = body.primary_color
    await access.session.flush()
    await menu_changed(access)
    return branding_of(access.tenant)


@router.post("/{kind}/upload-url", response_model=ImageUploadOut)
async def create_image_upload(
    kind: ImageKind, body: ImageUploadIn, access: Manager, storage: StorageDep
):
    """Passo 1 do envio da logo ou da capa: URL para o navegador enviar o arquivo direto ao armazenamento."""
    key = images.new_key(images.branding_prefix(access.tenant.id, kind), body.content_type)
    return ImageUploadOut(
        key=key,
        url=storage.presign_put(key, body.content_type, body.size),
        headers={"Content-Type": body.content_type},
        expires_in=UPLOAD_EXPIRES_SECONDS,
    )


@router.put("/{kind}", response_model=BrandingOut)
async def confirm_image(
    kind: ImageKind, body: ImageConfirmIn, access: Manager, storage: StorageDep
):
    """Passo 2: confere o arquivo e troca a logo ou a capa (a anterior é apagada depois do commit)."""
    tenant = access.tenant
    await images.check_upload(storage, images.branding_prefix(tenant.id, kind), body.key)
    attribute = f"{kind}_key"
    previous = getattr(tenant, attribute)
    setattr(tenant, attribute, body.key)
    await access.session.flush()
    await access.session.commit()
    if previous != body.key:
        await images.discard(storage, previous)
    await menu_changed(access)
    return branding_of(tenant)


@router.delete("/{kind}", status_code=204)
async def delete_image(kind: ImageKind, access: Manager, storage: StorageDep):
    tenant = access.tenant
    attribute = f"{kind}_key"
    previous = getattr(tenant, attribute)
    setattr(tenant, attribute, None)
    await access.session.commit()
    await images.discard(storage, previous)
    await menu_changed(access)
    return Response(status_code=204)
