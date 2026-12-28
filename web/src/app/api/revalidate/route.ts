import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";

import { menuTag } from "@/lib/menu";

/**
 * Invalida o cache do cardápio de uma cafeteria. Chamado pela API depois que o painel muda algo
 * (ver api/app/services/revalidate.py). Só aceita o segredo compartilhado: é um endpoint de sistema,
 * não de visitante.
 *
 * Usa o perfil "max": a próxima visita recebe a versão antiga enquanto a nova é buscada em segundo
 * plano. Para o cardápio isso é o certo: o cliente nunca espera pela API.
 */
export async function POST(request: Request) {
  const expected = process.env.REVALIDATE_SECRET;
  if (!expected || expected.length < 32) {
    return NextResponse.json({ error: "não configurado" }, { status: 503 });
  }
  if (request.headers.get("x-revalidate-secret") !== expected) {
    return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { slug?: unknown } | null;
  if (typeof body?.slug !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(body.slug)) {
    return NextResponse.json({ error: "slug inválido" }, { status: 422 });
  }

  revalidateTag(menuTag(body.slug), "max");
  return NextResponse.json({ revalidated: menuTag(body.slug) });
}
