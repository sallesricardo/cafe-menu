import type { Metadata } from "next";
import { Suspense } from "react";

import { PanelHeader } from "@/components/panel/panel-header";
import { SessionExpired } from "@/components/panel/session-expired";
import { getMe } from "@/lib/auth";

// Área privada: nunca aparece em buscadores
export const metadata: Metadata = { robots: { index: false, follow: false } };

// A casca (esqueleto) sai na hora; o usuário e o conteúdo chegam por streaming. Ler a sessão é
// dado de requisição, então precisa ficar atrás de <Suspense> (ver docs/adr/0003 e o guia do Next
// "Authentication with Cache Components").
export default function PanelLayout({ children }: LayoutProps<"/painel">) {
  return (
    <Suspense fallback={<PanelSkeleton />}>
      <PanelShell>{children}</PanelShell>
    </Suspense>
  );
}

async function PanelShell({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (!me) {
    // Cookie presente, mas a API não o aceita mais. Os filhos continuam sendo renderizados (as páginas
    // do painel devolvem `null` sem sessão): se o layout os descartasse, a validação "instant" do modo dev
    // acusaria "segment was dropped from rendering". REGRA: toda página do painel faz
    //   const me = await getMe(); if (!me) return null;
    // e o `npm run smoke:dev` confere isso abrindo as rotas com um token inválido.
    return (
      <>
        <SessionExpired />
        {children}
      </>
    );
  }
  return (
    <div className="flex min-h-screen flex-col">
      <PanelHeader user={{ email: me.email, name: me.full_name ?? null }} memberships={me.memberships} />
      <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">{children}</div>
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div className="flex min-h-screen flex-col" aria-busy="true" aria-label="Carregando o painel">
      <div className="h-14 border-b" />
      <div className="mx-auto w-full max-w-5xl flex-1 px-6 py-8">
        <div className="h-8 w-48 animate-pulse rounded-md bg-muted" />
      </div>
    </div>
  );
}
