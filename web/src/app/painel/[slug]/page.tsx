import { notFound } from "next/navigation";
import { Suspense } from "react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { authedServerApi } from "@/lib/api/server";
import { getMe } from "@/lib/auth";
import { canManage, roleLabel } from "@/lib/panel";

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
  const { data: categories } = await api.GET("/admin/{slug}/categories", { params: { path: { slug } } });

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
            {categories ? `${categories.length} cadastrada(s).` : "Não foi possível carregar."} O gerenciamento
            chega no próximo passo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="list-disc pl-5 text-sm">
            {categories?.map((c) => <li key={c.id}>{c.name}</li>)}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
