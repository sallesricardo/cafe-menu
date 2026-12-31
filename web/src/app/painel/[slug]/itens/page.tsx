import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { parseApiError } from "@/lib/api/errors";
import { authedServerApi } from "@/lib/api/server";
import { getMe } from "@/lib/auth";
import { fetchAllPages, groupByCategory, summarizeOptions } from "@/lib/items";
import { formatCents } from "@/lib/money";
import { canManage } from "@/lib/panel";

export const metadata: Metadata = { title: "Itens" };

export default function ItemsPage({ params }: PageProps<"/painel/[slug]/itens">) {
  return (
    <Suspense fallback={<div className="h-8 w-48 animate-pulse rounded-md bg-muted" />}>
      <ItemsContent params={params} />
    </Suspense>
  );
}

async function ItemsContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const me = await getMe();
  if (!me) return null; // o layout mostra "sessão expirada"
  const membership = me.memberships.find((m) => m.slug === slug);
  if (!membership) notFound();
  const manage = canManage(membership.role);

  const api = await authedServerApi();
  const [categoriesResult, { items, total, truncated }] = await Promise.all([
    api.GET("/admin/{slug}/categories", { params: { path: { slug } } }),
    fetchAllPages(async (limit, offset) => {
      const { data, error, response } = await api.GET("/admin/{slug}/items", {
        params: { path: { slug }, query: { limit, offset } },
      });
      if (!response.ok || !data) throw parseApiError(response.status, error); // cai no error.tsx do painel
      return data;
    }),
  ]);
  if (!categoriesResult.response.ok || !categoriesResult.data) {
    throw parseApiError(categoriesResult.response.status, categoriesResult.error);
  }
  const categories = categoriesResult.data;
  const groups = groupByCategory(categories, items);

  return (
    <div className="grid max-w-3xl gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href={`/painel/${slug}`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
            ← {membership.name}
          </Link>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Itens</h1>
          <p className="text-sm text-muted-foreground">
            {total} {total === 1 ? "item" : "itens"} em {categories.length}{" "}
            {categories.length === 1 ? "categoria" : "categorias"}.
          </p>
        </div>
        {manage && categories.length > 0 ? (
          <Link href={`/painel/${slug}/itens/novo`} className={buttonVariants()}>
            Novo item
          </Link>
        ) : null}
      </div>

      {!manage ? (
        <Alert role="status">
          <AlertDescription>
            Você tem acesso somente leitura. Donos e administradores gerenciam os itens.
          </AlertDescription>
        </Alert>
      ) : null}
      {truncated ? (
        <Alert role="status">
          <AlertDescription>
            Mostrando {items.length} de {total} itens. Use as categorias para localizar o que falta.
          </AlertDescription>
        </Alert>
      ) : null}

      {categories.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Os itens ficam dentro de categorias.{" "}
          {manage ? (
            <Link href={`/painel/${slug}/categorias`} className="text-foreground underline underline-offset-4">
              Crie a primeira categoria
            </Link>
          ) : (
            "Peça a um administrador para criar a primeira categoria."
          )}
        </p>
      ) : (
        groups.map(({ category, items: groupItems }) => (
          <section key={category.id} aria-label={category.name} className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-medium">
                {category.name} <span className="text-sm font-normal text-muted-foreground">({groupItems.length})</span>
              </h2>
              {manage ? (
                <Link
                  href={`/painel/${slug}/itens/novo?categoria=${category.id}`}
                  className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  Novo item aqui
                </Link>
              ) : null}
            </div>
            {groupItems.length === 0 ? (
              <p className="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
                Nenhum item nesta categoria.
              </p>
            ) : (
              <ul className="grid gap-2">
                {groupItems.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/painel/${slug}/itens/${item.id}`}
                      className="flex items-center justify-between gap-3 rounded-lg border bg-card p-3 transition-colors hover:bg-accent"
                    >
                      {item.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element -- miniatura do armazenamento
                        <img src={item.image_url} alt="" className="size-12 shrink-0 rounded-md object-cover" />
                      ) : null}
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{item.name}</span>
                        <span className="block text-sm text-muted-foreground">
                          {summarizeOptions(item.options)}
                          {!item.available || item.featured ? (
                            <span className="mt-1 flex flex-wrap gap-1">
                              {!item.available ? (
                                <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                                  Esgotado
                                </span>
                              ) : null}
                              {item.featured ? (
                                <span className="rounded-full border px-2 py-0.5 text-xs">Destaque</span>
                              ) : null}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      <span className="shrink-0 font-medium tabular-nums">{formatCents(item.price_cents)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))
      )}
    </div>
  );
}
