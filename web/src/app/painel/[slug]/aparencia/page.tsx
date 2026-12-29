import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { BrandingForm } from "@/components/branding/branding-form";
import { parseApiError } from "@/lib/api/errors";
import { authedServerApi } from "@/lib/api/server";
import { getMe } from "@/lib/auth";
import { canManage } from "@/lib/panel";

export const metadata: Metadata = { title: "Aparência" };

export default function BrandingPage({ params }: PageProps<"/painel/[slug]/aparencia">) {
  return (
    <Suspense fallback={<div className="h-8 w-48 animate-pulse rounded-md bg-muted" />}>
      <BrandingContent params={params} />
    </Suspense>
  );
}

async function BrandingContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const me = await getMe();
  if (!me) return null; // o layout mostra "sessão expirada"
  const membership = me.memberships.find((m) => m.slug === slug);
  if (!membership) notFound();

  const api = await authedServerApi();
  const { data, error, response } = await api.GET("/admin/{slug}/branding", { params: { path: { slug } } });
  if (!response.ok || !data) throw parseApiError(response.status, error);

  return (
    <div className="grid max-w-2xl gap-6">
      <div>
        <Link href={`/painel/${slug}`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← {membership.name}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">Aparência</h1>
        <p className="text-sm text-muted-foreground">Cor, logo e capa do cardápio público da cafeteria.</p>
      </div>
      <BrandingForm slug={slug} initial={data} canManage={canManage(membership.role)} />
    </div>
  );
}
