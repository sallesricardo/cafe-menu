"""Imagens em armazenamento compatível com S3.

O navegador envia o arquivo DIRETO ao armazenamento com uma URL pré-assinada; a API só assina, confere o
que chegou e guarda a chave. O boto3 é bloqueante: as chamadas de rede rodam em thread.
"""

import asyncio
from dataclasses import dataclass
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from app.config import settings

UPLOAD_EXPIRES_SECONDS = 300


class StorageError(Exception):
    """Falha ao falar com o armazenamento (fora do ar, credenciais erradas...)."""


@dataclass
class StoredObject:
    size: int
    content_type: str
    head: bytes  # primeiros bytes, para conferir o formato de verdade


class Storage:
    def __init__(self) -> None:
        self.bucket = settings.s3_bucket
        self.client = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint,
            aws_access_key_id=settings.s3_access_key,
            aws_secret_access_key=settings.s3_secret_key,
            region_name=settings.s3_region,
            config=Config(
                signature_version="s3v4",
                s3={"addressing_style": "path"},
                request_checksum_calculation="when_required",  # não exige checksum no PUT do navegador
                connect_timeout=3,
                read_timeout=10,
                retries={"max_attempts": 2},
            ),
        )

    def presign_put(self, key: str, content_type: str, size: int) -> str:
        """Tipo e tamanho entram na assinatura: outro valor é recusado pelo armazenamento (403)."""
        return self.client.generate_presigned_url(
            "put_object",
            Params={
                "Bucket": self.bucket,
                "Key": key,
                "ContentType": content_type,
                "ContentLength": size,
            },
            ExpiresIn=UPLOAD_EXPIRES_SECONDS,
        )

    async def inspect(self, key: str) -> StoredObject | None:
        def _inspect() -> StoredObject | None:
            try:
                info = self.client.head_object(Bucket=self.bucket, Key=key)
                body = self.client.get_object(Bucket=self.bucket, Key=key, Range="bytes=0-11")[
                    "Body"
                ]
                return StoredObject(info["ContentLength"], info.get("ContentType", ""), body.read())
            except ClientError as exc:
                if exc.response["Error"]["Code"] in ("404", "NoSuchKey", "NotFound"):
                    return None
                raise StorageError(str(exc)) from exc
            except BotoCoreError as exc:
                raise StorageError(str(exc)) from exc

        return await asyncio.to_thread(_inspect)

    async def delete(self, key: str) -> None:
        try:
            await asyncio.to_thread(self.client.delete_object, Bucket=self.bucket, Key=key)
        except (ClientError, BotoCoreError) as exc:
            raise StorageError(str(exc)) from exc

    def prepare_bucket(self) -> None:
        """Cria o bucket (se faltar) e libera CORS só para o frontend. Sem regra, o SeaweedFS aceita
        qualquer origem."""
        try:
            self.client.head_bucket(Bucket=self.bucket)
        except ClientError:
            self.client.create_bucket(Bucket=self.bucket)
        self.client.put_bucket_cors(
            Bucket=self.bucket,
            CORSConfiguration={
                "CORSRules": [
                    {
                        "AllowedOrigins": [settings.web_origin],
                        "AllowedMethods": ["PUT"],
                        "AllowedHeaders": ["content-type"],
                        "MaxAgeSeconds": 600,
                    }
                ]
            },
        )


@lru_cache
def get_storage() -> Storage:
    """Dependência do FastAPI (os testes a substituem)."""
    return Storage()


def public_url(key: str) -> str:
    return f"{settings.s3_public_url.rstrip('/')}/{key}"
