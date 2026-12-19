"""Exporta o OpenAPI da aplicação: `python -m app.export_openapi ../web/openapi.json`.

É a fonte do cliente tipado do frontend (`npm run api:generate`, em web/). Não precisa de banco:
a aplicação só monta as rotas e o schema.
"""

import json
import sys
from pathlib import Path

from app.main import app


def render() -> str:
    # indent e ensure_ascii=False: diff legível no Git; sem sort_keys: a ordem das rotas é informativa
    return json.dumps(app.openapi(), indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if target is None:
        sys.stdout.write(render())
    else:
        target.write_text(render(), encoding="utf-8")
        print(f"OpenAPI exportado para {target}")
