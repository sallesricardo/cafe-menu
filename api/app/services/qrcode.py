"""QR code do cardápio público: aponta para {WEB_PUBLIC_URL}/{slug}.

Gerado na hora, sem cache: é barato e o PDF leva o nome atual da cafeteria. Sem dados sensíveis.
"""

import io

import segno
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas

from app.config import settings

MAX_TITLE_WIDTH = 480  # pontos; o nome da cafeteria encolhe até caber
QR_SIZE = 340  # pontos, lado do QR no PDF


def make_qr(url: str) -> segno.QRCode:
    """QR padrão (não Micro QR): o Micro QR tem um só marcador de canto e as câmeras de celular nem
    sempre o leem. micro=False força o formato que todo leitor reconhece."""
    return segno.make(url, error="m", micro=False)


def menu_url(slug: str) -> str:
    return f"{settings.web_public_url.rstrip('/')}/{slug}"


def png_bytes(url: str) -> bytes:
    buffer = io.BytesIO()
    # erro "M" (15%): equilíbrio entre densidade e leitura por câmera de celular
    make_qr(url).save(buffer, kind="png", scale=12, border=4)
    return buffer.getvalue()


def dark_module_positions(url: str) -> list[tuple[int, int]]:
    """Posição (coluna, linha) dos módulos escuros, com a origem no canto INFERIOR esquerdo da página.

    A matriz do segno tem a linha 0 no topo; o PDF tem o eixo y para cima. Esta conversão fica isolada
    aqui para ser testada: uma inversão daria um QR de cabeça para baixo no papel.
    """
    matrix = make_qr(url).matrix
    size = len(matrix)
    return [
        (col, size - 1 - row)
        for row, line in enumerate(matrix)
        for col, dark in enumerate(line)
        if dark
    ]


def pdf_bytes(name: str, url: str) -> bytes:
    """Página A4 com o nome da cafeteria, o QR desenhado como vetor e o endereço impresso."""
    module = QR_SIZE / len(make_qr(url).matrix)

    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    width, height = A4
    pdf.setTitle(f"QR code: {name}")

    font_size = 30
    while stringWidth(name, "Helvetica-Bold", font_size) > MAX_TITLE_WIDTH and font_size > 12:
        font_size -= 1
    pdf.setFont("Helvetica-Bold", font_size)
    pdf.drawCentredString(width / 2, height - 90, name)

    left = (width - QR_SIZE) / 2
    bottom = height / 2 - QR_SIZE / 2
    pdf.setFillColorRGB(0, 0, 0)
    for x, y in dark_module_positions(url):
        pdf.rect(left + x * module, bottom + y * module, module, module, stroke=0, fill=1)

    pdf.setFont("Helvetica", 13)
    pdf.drawCentredString(width / 2, bottom - 40, url)
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()
