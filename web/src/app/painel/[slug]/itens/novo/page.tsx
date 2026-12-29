import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { ItemForm } from "@/components/items/item-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { parseApiError } from "@/lib/api/errors";
import { authedServerApi } from "@/lib/api/server";
import { getMe } from "@/lib/auth";
import { canManage } from "@/lib/panel";

export const metadata: Metadata = { title: "Novo item" };

export default function NewItemPage(props: PageProps<"/painel/[slug]/itens/novo">) {
  return (
    <Suspense fallback={<div className="h-8 w-48 animate-pulse rounded-md bg-muted" />}>
      <NewItemContent params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

async function NewItemContent({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const { categoria } = await searchParams;
  const me = await getMe();
  if (!me) return null; // o layout mostra "sessão expirada"
  const membership = me.memberships.find((m) => m.slug === slug);
  if (!membership) notFound();

  const back = (
    <Link href={`/painel/${slug}/itens`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
      ← Itens
    </Link>
  );

  if (!canManage(membership.role)) {
    return (
      <div className="grid max-w-xl gap-3">
        {back}
        <p className="text-sm text-muted-foreground">Somente donos e administradores criam itens.</p>
      </div>
    );
  }

  const api = await authedServerApi();
  const {
    data: categories,
    error,
    response,
  } = await api.GET("/admin/{slug}/categories", { params: { path: { slug } } });
  if (!response.ok || !categories) throw parseApiError(response.status, error);

  if (categories.length === 0) {
    return (
      <div className="grid max-w-xl gap-3">
        {back}
        <p className="text-sm text-muted-foreground">
          Os itens ficam dentro de categorias.{" "}
          <Link href={`/painel/${slug}/categorias`} className="text-foreground underline underline-offset-4">
            Crie a primeira categoria
          </Link>{" "}
          e volte aqui.
        </p>
      </div>
    );
  }

  const preselected =
    typeof categoria === "string" && categories.some((c) => c.id === categoria) ? categoria : undefined;
  return (
    <div className="grid max-w-xl gap-4">
      <div>
        {back}
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Novo item</h1>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Dados do item</CardTitle>
        </CardHeader>
        <CardContent>
          <ItemForm slug={slug} categories={categories} defaultCategoryId={preselected} />
        </CardContent>
      </Card>
    </div>
  );
}
