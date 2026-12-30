import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { MenuView } from "@/components/menu/menu-view";
import { getMenu } from "@/lib/menu";
import { buildMenuMetadata, menuJsonLd, notFoundMetadata, safeJsonForScript } from "@/lib/seo";

// Conteúdo estático por cafeteria: o slug vem da URL, mas o cardápio é o mesmo para todos.
export async function generateMetadata({ params }: PageProps<"/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const menu = await getMenu(slug);
  if (!menu) return notFoundMetadata; // status 200 por limitação do Next: sem noindex, o buscador indexaria a tela de erro
  return buildMenuMetadata(menu);
}

export default function PublicMenuPage({ params }: PageProps<"/[slug]">) {
  return (
    <Suspense fallback={<MenuSkeleton />}>
      <MenuContent params={params} />
    </Suspense>
  );
}

async function MenuContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const menu = await getMenu(slug);
  if (!menu) notFound();
  return (
    <>
      {/* Dados estruturados para buscadores: o JSON é escapado para não conseguir fechar o <script> */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonForScript(menuJsonLd(menu)) }} />
      <MenuView menu={menu} />
    </>
  );
}

function MenuSkeleton() {
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-8" aria-busy="true" aria-label="Carregando o cardápio">
      <div className="h-8 w-48 animate-pulse rounded-md bg-muted" />
    </div>
  );
}
