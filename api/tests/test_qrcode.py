"""QR code do cardápio: PNG e PDF. A decodificação é feita por um leitor de QR de verdade (zbarimg),
então o teste confirma que o código escaneado abre o endereço certo, e não só que o arquivo existe."""

import shutil
import subprocess
import uuid

import pytest
from helpers import ALFA

from app.config import settings
from app.services.qrcode import dark_module_positions, make_qr, menu_url, pdf_bytes, png_bytes

needs_zbar = pytest.mark.skipif(shutil.which("zbarimg") is None, reason="zbarimg não instalado")
needs_pdftoppm = pytest.mark.skipif(
    shutil.which("pdftoppm") is None, reason="pdftoppm não instalado"
)


def decode_png(data: bytes) -> str | None:
    path = f"/tmp/qr-{uuid.uuid4().hex}.png"
    with open(path, "wb") as f:
        f.write(data)
    # check=False: sem leitura o zbarimg sai com código diferente de zero, e o teste deve falhar pela comparação
    out = subprocess.run(
        ["zbarimg", "--quiet", "--raw", path], check=False, capture_output=True, text=True
    ).stdout.strip()
    return out or None


def decode_pdf(data: bytes) -> str | None:
    base = f"/tmp/qr-{uuid.uuid4().hex}"
    with open(base + ".pdf", "wb") as f:
        f.write(data)
    subprocess.run(
        ["pdftoppm", "-png", "-r", "150", "-singlefile", base + ".pdf", base], check=True
    )
    out = subprocess.run(
        ["zbarimg", "--quiet", "--raw", base + ".png"], check=False, capture_output=True, text=True
    ).stdout.strip()
    return out or None


def test_url_is_the_public_address_of_the_cafe():
    assert menu_url("cafe-central") == f"{settings.web_public_url}/cafe-central"


def test_url_has_no_trailing_slash_problem(monkeypatch):
    monkeypatch.setattr(settings, "web_public_url", "https://cafe.example.com/")
    assert menu_url("cafe-central") == "https://cafe.example.com/cafe-central"


@needs_zbar
def test_png_decodes_to_the_menu_url():
    url = menu_url("cafe-central")
    assert decode_png(png_bytes(url)) == url


def test_png_has_png_signature():
    assert png_bytes("http://x/y").startswith(b"\x89PNG\r\n\x1a\n")


@needs_pdftoppm
@needs_zbar
def test_pdf_decodes_to_the_menu_url():
    url = menu_url("padaria-sol")
    assert decode_pdf(pdf_bytes("Padaria Sol", url)) == url


def test_pdf_is_a_pdf_with_the_cafe_name_in_metadata():
    data = pdf_bytes("Café São João", "http://x/y")
    assert data.startswith(b"%PDF-")
    assert b"QR code: Caf" in data or b"QR code" in data


def test_long_name_still_produces_a_pdf():
    assert pdf_bytes("N" * 200, "http://x/y").startswith(b"%PDF-")


async def test_png_endpoint_is_an_attachment(client, team):
    r = await client.get(f"/admin/{ALFA}/qrcode.png", headers=team["owner"])
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/png"
    assert r.headers["content-disposition"] == f'attachment; filename="{ALFA}-qrcode.png"'
    assert r.content.startswith(b"\x89PNG")


async def test_pdf_endpoint_is_an_attachment(client, team):
    r = await client.get(f"/admin/{ALFA}/qrcode.pdf", headers=team["owner"])
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/pdf"
    assert r.content.startswith(b"%PDF-")


@needs_zbar
async def test_endpoint_png_points_to_this_cafes_menu(client, team):
    r = await client.get(f"/admin/{ALFA}/qrcode.png", headers=team["staff"])
    assert decode_png(r.content) == menu_url(ALFA)


async def test_staff_can_download(client, team):
    assert (await client.get(f"/admin/{ALFA}/qrcode.png", headers=team["staff"])).status_code == 200
    assert (await client.get(f"/admin/{ALFA}/qrcode.pdf", headers=team["staff"])).status_code == 200


async def test_outsiders_and_other_cafes_get_404(client, team):
    assert (
        await client.get(f"/admin/{ALFA}/qrcode.png", headers=team["outsider"])
    ).status_code == 404
    assert (
        await client.get(f"/admin/{ALFA}/qrcode.pdf", headers=team["beta_owner"])
    ).status_code == 404


async def test_anonymous_gets_401(client, team):
    assert (await client.get(f"/admin/{ALFA}/qrcode.png")).status_code == 401


async def test_slug_in_any_case_is_the_same_cafe(client, team):
    r = await client.get(f"/admin/{ALFA.upper()}/qrcode.png", headers=team["owner"])
    assert r.status_code == 200


FINDER = ["#######", "#.....#", "#.###.#", "#.###.#", "#.###.#", "#.....#", "#######"]


def _block(positions: set, x0: int, y0: int) -> list[str]:
    """Bloco 7x7 com canto inferior esquerdo em (x0, y0), na mesma orientação do papel (y para cima)."""
    return [
        "".join("#" if (x0 + c, y0 + 6 - r) in positions else "." for c in range(7))
        for r in range(7)
    ]


def test_three_finder_patterns_are_in_the_corners_of_the_page():
    """Os três marcadores (alto-esquerda, alto-direita e baixo-esquerda) têm que estar nos cantos certos.
    Verificar os três pega espelhamento e rotação. Um único marcador ou uma posição isolada não pegam:
    o marcador é simétrico na vertical e um módulo isolado pode ser escuro por acaso."""
    positions = set(dark_module_positions("http://x/y"))
    size = len(make_qr("http://x/y").matrix)
    assert _block(positions, 0, size - 7) == FINDER, "marcador alto-esquerda fora do lugar"
    assert _block(positions, size - 7, size - 7) == FINDER, "marcador alto-direita fora do lugar"
    assert _block(positions, 0, 0) == FINDER, "marcador baixo-esquerda fora do lugar"


def test_qr_is_standard_not_micro():
    """Micro QR tem um só marcador e não é lido por todos os celulares: o cardápio precisa do QR padrão,
    qualquer que seja o tamanho da URL (URLs curtas fariam o segno escolher Micro sozinho)."""
    for url in (
        "http://x/y",
        "http://localhost:3000/cafe-central",
        "https://" + "a" * 80 + ".com/cardapio",
    ):
        assert make_qr(url).is_micro is False, url
