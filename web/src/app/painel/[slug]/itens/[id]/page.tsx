import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ItemForm } from "@/components/items/item-form";
import { OptionsManager } from "@/components/items/options-manager";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { parseApiError } from "@/lib/api/errors";
import { authedServerApi } from "@/lib/api/server";
import { getMe } from "@/lib/auth";
import { formatCents } from "@/lib/money";
import { canManage } from "@/lib/panel";

export const metadata: Metadata = { title: "Item" };

export default function ItemPage({ params }: PageProps<"/painel/[slug]/itens/[id]">) {
  return (
    <Suspense fallback={<div className="h-8 w-48 animate-pulse rounded-md bg-muted" />}>
      <ItemContent params={params} />
    </Suspense>
  );
}

async function ItemContent({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const me = await getMe();
  if (!me) return null; // o layout mostra "sessão expirada"
  const membership = me.memberships.find((m) => m.slug === slug);
  if (!membership) notFound();
  const manage = canManage(membership.role);

  const api = await authedServerApi();
  const [itemResult, categoriesResult] = await Promise.all([
    api.GET("/admin/{slug}/items/{item_id}", { params: { path: { slug, item_id: id } } }),
    api.GET("/admin/{slug}/categories", { params: { path: { slug } } }),
  ]);
  // 404: não existe (ou é de outra cafeteria). 422: o id da URL nem é um UUID. Nos dois casos, "não encontrado".
  if (itemResult.response.status === 404 || itemResult.response.status === 422) notFound();
  if (!itemResult.response.ok || !itemResult.data) throw parseApiError(itemResult.response.status, itemResult.error);
  if (!categoriesResult.response.ok || !categoriesResult.data) {
    throw parseApiError(categoriesResult.response.status, categoriesResult.error);
  }
  const item = itemResult.data;
  const categories = categoriesResult.data;
  const categoryName = categories.find((c) => c.id === item.category_id)?.name ?? "—";

  return (
    <div className="grid max-w-2xl gap-6">
      <div>
        <Link
          href={`/painel/${slug}/itens`}
          className="text-sm text-muted-foreground underline-offset-4 hover:underline"
        >
          ← Itens
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{item.name}</h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Dados do item</CardTitle>
        </CardHeader>
        <CardContent>
          {manage ? (
            <ItemForm slug={slug} categories={categories} item={item} />
          ) : (
            <dl className="grid gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Categoria</dt>
                <dd>{categoryName}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Preço</dt>
                <dd>{formatCents(item.price_cents)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Descrição</dt>
                <dd>{item.description ?? "—"}</dd>
              </div>
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Opções</CardTitle>
        </CardHeader>
        <CardContent>
          <OptionsManager slug={slug} itemId={item.id} initial={item.options} canManage={manage} />
        </CardContent>
      </Card>
    </div>
  );
}
