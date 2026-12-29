import type { Metadata } from "next";
import { Suspense } from "react";
import { Coffee } from "lucide-react";

import Link from "next/link";

import { Badge } from "@/components/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { publicServerApi } from "@/lib/api/server";

export const metadata: Metadata = {
  title: "Cardápio digital para cafeterias",
  description: "Crie o cardápio da sua cafeteria e compartilhe por link e QR code.",
};

// Pergunta à API se ela está de pé, pelo cliente tipado. Falha de rede conta como "fora do ar".
async function isApiOnline(): Promise<boolean> {
  try {
    const api = await publicServerApi();
    const { data, response } = await api.GET("/health");
    return response.ok && data?.status === "ok";
  } catch {
    return false;
  }
}

// Dado dinâmico: com Cache Components ele precisa ficar dentro de <Suspense>, e a casca da
// página (título, textos) é entregue antes dele.
async function ApiStatus() {
  return <Badge online={await isApiOnline()} />;
}

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-8 px-6 py-16">
      <div className="flex flex-col gap-3">
        <Coffee className="size-10" aria-hidden />
        <h1 className="text-3xl font-semibold tracking-tight">Cardápio para cafeterias</h1>
        <p className="text-muted-foreground">
          Cada cafeteria gerencia o próprio cardápio em um painel e o compartilha por link e QR code.
        </p>
        <div className="flex gap-3">
          <Link href="/login" className={buttonVariants()}>
            Entrar
          </Link>
          <Link href="/cadastro" className={buttonVariants({ variant: "outline" })}>
            Criar conta
          </Link>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Estado do sistema</CardTitle>
          <CardDescription>Consulta a API pelo cliente gerado a partir do OpenAPI.</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <span className="text-sm">API</span>
          <Suspense fallback={<span className="text-sm text-muted-foreground">verificando…</span>}>
            <ApiStatus />
          </Suspense>
        </CardContent>
      </Card>
    </main>
  );
}
