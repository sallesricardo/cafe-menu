import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { authedServerApi } from "@/lib/api/server";
import { getMe } from "@/lib/auth";
import { canManage, roleLabel } from "@/lib/panel";

export const metadata: Metadata = { title: "Painel da cafeteria" };

export default function CafePage({ params }: PageProps<"/painel/[slug]">) {
  // `params` é dado de requisição: lido dentro do <Suspense>, junto com o resto
  return (
    <Suspense fallback={<div className="h-8 w-48 animate-pulse rounded-md bg-muted" />}>
      <CafeDashboard params={params} />
    </Suspense>
  );
}

async function CafeDashboard({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const me = await getMe();
  if (!me) return null; // o layout mostra "sessão expirada"
  const membership = me.memberships.find((m) => m.slug === slug);
  if (!membership) notFound(); // sem vínculo = a cafeteria "não existe" para este usuário (igual à API)

  // Primeira chamada autenticada ao painel da API: confirma que o cookie e o slug funcionam juntos.
  const api = await authedServerApi();
  const [{ data: categories }, { data: itemsPage }] = await Promise.all([
    api.GET("/admin/{slug}/categories", { params: { path: { slug } } }),
    api.GET("/admin/{slug}/items", { params: { path: { slug }, query: { limit: 1 } } }), // só para saber o total
  ]);

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{membership.name}</h1>
        <p className="text-sm text-muted-foreground">
          Seu papel: {roleLabel(membership.role)}
          {canManage(membership.role) ? "" : " (somente leitura)"}
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Categorias</CardTitle>
          <CardDescription>
            {categories ? `${categories.length} cadastrada(s).` : "Não foi possível carregar."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <ul className="list-disc pl-5 text-sm">
            {categories?.map((c) => (
              <li key={c.id}>{c.name}</li>
            ))}
          </ul>
          <Link
            href={`/painel/${slug}/categorias`}
            className={buttonVariants({ variant: "outline", className: "self-start" })}
          >
            {canManage(membership.role) ? "Gerenciar categorias" : "Ver categorias"}
          </Link>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Itens</CardTitle>
          <CardDescription>
            {itemsPage ? `${itemsPage.total} cadastrado(s).` : "Não foi possível carregar."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href={`/painel/${slug}/itens`}
            className={buttonVariants({ variant: "outline", className: "self-start" })}
          >
            {canManage(membership.role) ? "Gerenciar itens" : "Ver itens"}
          </Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Aparência</CardTitle>
          <CardDescription>Cor, logo e capa do cardápio público.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href={`/painel/${slug}/aparencia`}
            className={buttonVariants({ variant: "outline", className: "self-start" })}
          >
            {canManage(membership.role) ? "Gerenciar aparência" : "Ver aparência"}
          </Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>QR code</CardTitle>
          <CardDescription>Imprima e coloque na mesa: quem escaneia abre o cardápio.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link
            href={`/painel/${slug}/qrcode`}
            className={buttonVariants({ variant: "outline", className: "self-start" })}
          >
            Ver QR code
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
