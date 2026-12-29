"""Avisa o frontend que o cardápio de uma cafeteria mudou, para descartar o cache.

É melhor esforço: se o frontend estiver fora do ar, a mudança aparece quando o cache expirar
(perfil "max" de cacheLife) e a falha só vai para o log. Nunca derruba a requisição do painel.
"""

import asyncio
import logging

import httpx

from app.config import settings

log = logging.getLogger("app")


def make_client() -> httpx.AsyncClient:
    """Ponto de extensão: os testes trocam esta função, e não o httpx inteiro."""
    return httpx.AsyncClient(timeout=3)


async def revalidate_menu(slug: str) -> None:
    if not settings.revalidate_secret:
        # Desligado de propósito em desenvolvimento, mas não em silêncio: sem o aviso, o cardápio
        # parece "não atualizar" e a causa fica escondida.
        log.warning(
            "revalidação do cardápio %s não enviada: REVALIDATE_SECRET não está definido", slug
        )
        return
    try:
        async with make_client() as client:
            response = await client.post(
                f"{settings.web_internal_url}/api/revalidate",
                json={"slug": slug},
                headers={"x-revalidate-secret": settings.revalidate_secret},
            )
        if response.status_code != 200:
            log.warning("revalidação do cardápio %s respondeu %s", slug, response.status_code)
    except httpx.HTTPError:
        log.exception("não foi possível avisar o frontend sobre o cardápio %s", slug)


def schedule_menu_revalidation(background: set[asyncio.Task], slug: str) -> None:
    """Dispara a revalidação em segundo plano. O conjunto guarda a referência até terminar."""
    task = asyncio.create_task(revalidate_menu(slug))
    background.add(task)
    task.add_done_callback(background.discard)
