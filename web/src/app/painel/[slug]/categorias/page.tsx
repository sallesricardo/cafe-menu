import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { CategoryManager } from "@/components/categories/category-manager";
import { parseApiError } from "@/lib/api/errors";
import { authedServerApi } from "@/lib/api/server";
import { getMe } from "@/lib/auth";
import { canManage } from "@/lib/panel";

export const metadata: Metadata = { title: "Categorias" };

export default function CategoriesPage({ params }: PageProps<"/painel/[slug]/categorias">) {
  return (
    <Suspense fallback={<div className="h-8 w-48 animate-pulse rounded-md bg-muted" />}>
      <CategoriesContent params={params} />
    </Suspense>
  );
}

async function CategoriesContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const me = await getMe();
  if (!me) return null; // o layout mostra "sessão expirada"
  const membership = me.memberships.find((m) => m.slug === slug);
  if (!membership) notFound();

  const api = await authedServerApi();
  const { data, error, response } = await api.GET("/admin/{slug}/categories", { params: { path: { slug } } });
  if (!response.ok || !data) throw parseApiError(response.status, error); // cai no error.tsx do painel

  return (
    <div className="grid max-w-2xl gap-6">
      <div>
        <Link href={`/painel/${slug}`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← {membership.name}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Categorias</h1>
        <p className="text-sm text-muted-foreground">
          A ordem daqui é a ordem do cardápio. Arraste pela alça, ou use as setas.
        </p>
      </div>
      <CategoryManager slug={slug} initial={data} canManage={canManage(membership.role)} />
    </div>
  );
}
