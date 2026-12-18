"""Paginação por limit/offset para listagens que podem crescer (hoje: itens do painel).

Resposta: {"data": [...], "total": 123, "limit": 50, "offset": 0}. A ordenação de cada listagem
precisa ser total (terminar em um desempate único, como o id), senão itens repetem ou somem
entre páginas.
"""

from typing import Annotated, Generic, TypeVar

from fastapi import Depends, Query
from pydantic import BaseModel

T = TypeVar("T")

DEFAULT_LIMIT = 50
MAX_LIMIT = 100
MAX_OFFSET = 100_000


class Page(BaseModel, Generic[T]):
    data: list[T]
    total: int  # quantos existem com os mesmos filtros, não só nesta página
    limit: int
    offset: int


class PageParams:
    def __init__(
        self,
        limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
        offset: Annotated[int, Query(ge=0, le=MAX_OFFSET)] = 0,
    ):
        self.limit = limit
        self.offset = offset


Pagination = Annotated[PageParams, Depends()]
