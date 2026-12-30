import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { QrCodePanel } from "@/components/qrcode/qrcode-panel";
import { getMe } from "@/lib/auth";
import { WEB_PUBLIC_URL } from "@/lib/api/server";

export const metadata: Metadata = { title: "QR code" };

export default function QrCodePage({ params }: PageProps<"/painel/[slug]/qrcode">) {
  return (
    <Suspense fallback={<div className="h-8 w-48 animate-pulse rounded-md bg-muted" />}>
      <QrCodeContent params={params} />
    </Suspense>
  );
}

async function QrCodeContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const me = await getMe();
  if (!me) return null; // o layout mostra "sessão expirada"
  const membership = me.memberships.find((m) => m.slug === slug);
  if (!membership) notFound();

  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href={`/painel/${slug}`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← {membership.name}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">QR code</h1>
        <p className="text-sm text-muted-foreground">Coloque na mesa ou na vitrine: quem escaneia abre o cardápio.</p>
      </div>
      <QrCodePanel slug={slug} cafe={membership.name} publicUrl={`${WEB_PUBLIC_URL}/${slug}`} />
    </div>
  );
}
