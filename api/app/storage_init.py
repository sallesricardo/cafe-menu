"""Prepara o bucket das imagens: `python -m app.storage_init` (idempotente)."""

from app.config import settings
from app.storage import Storage

if __name__ == "__main__":
    Storage().prepare_bucket()
    print(f"Bucket '{settings.s3_bucket}' pronto; CORS liberado para {settings.web_origin}")
