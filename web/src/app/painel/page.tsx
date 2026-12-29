import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CreateCafeForm } from "@/components/panel/create-cafe-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getMe } from "@/lib/auth";
import { panelHome, roleLabel } from "@/lib/panel";

export const metadata: Metadata = { title: "Painel" };

export default function PanelIndex() {
  return (
    <Suspense fallback={<div className="h-8 w-48 animate-pulse rounded-md bg-muted" />}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const me = await getMe();
  if (!me) return null; // o layout mostra "sessão expirada"
  const home = panelHome(me.memberships);

  if (home.kind === "redirect") redirect(`/painel/${home.slug}`);

  if (home.kind === "create") {
    return (
      <Card className="max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">Crie sua primeira cafeteria</CardTitle>
          <CardDescription>Você será o dono e poderá convidar a equipe depois.</CardDescription>
        </CardHeader>
        <CardContent>
          <CreateCafeForm />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Escolha uma cafeteria</h1>
      <ul className="grid gap-3 sm:grid-cols-2">
        {me.memberships.map((m) => (
          <li key={m.tenant_id}>
            <Link href={`/painel/${m.slug}`} className="block rounded-xl border p-4 transition-colors hover:bg-accent">
              <span className="font-medium">{m.name}</span>
              <span className="block text-sm text-muted-foreground">{roleLabel(m.role)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
