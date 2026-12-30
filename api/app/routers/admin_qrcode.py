from fastapi import APIRouter, Response

from app.access import Member
from app.services.qrcode import menu_url, pdf_bytes, png_bytes

router = APIRouter(prefix="/admin/{slug}", tags=["painel: QR code"])

# Qualquer participante baixa o QR (é o endereço público do cardápio, sem dado sensível).


@router.get("/qrcode.png", responses={200: {"content": {"image/png": {}}}})
async def qrcode_png(access: Member):
    return Response(
        content=png_bytes(menu_url(access.tenant.slug)),
        media_type="image/png",
        headers={"Content-Disposition": f'attachment; filename="{access.tenant.slug}-qrcode.png"'},
    )


@router.get("/qrcode.pdf", responses={200: {"content": {"application/pdf": {}}}})
async def qrcode_pdf(access: Member):
    return Response(
        content=pdf_bytes(access.tenant.name, menu_url(access.tenant.slug)),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{access.tenant.slug}-qrcode.pdf"'},
    )
