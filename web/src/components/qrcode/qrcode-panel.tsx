import { Download } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";

type Props = { slug: string; cafe: string; publicUrl: string };

/**
 * QR do cardápio: prévia e downloads. Os arquivos vêm do proxy (/api), então o cookie de login
 * segue junto, como nas demais telas do painel.
 */
export function QrCodePanel({ slug, cafe, publicUrl }: Props) {
  return (
    <div className="grid gap-6 md:grid-cols-[auto_1fr] md:items-start">
      {/* eslint-disable-next-line @next/next/no-img-element -- prévia do QR gerado pela API, sem otimizador */}
      <img
        src={`/api/admin/${slug}/qrcode.png`}
        alt={`QR code do cardápio de ${cafe}`}
        width={240}
        height={240}
        className="size-60 rounded-lg border bg-white p-2"
      />
      <div className="grid gap-4">
        <div>
          <p className="text-sm text-muted-foreground">Aponta para</p>
          <p className="break-all font-mono text-sm">{publicUrl}</p>
        </div>
        <p className="text-sm text-muted-foreground">
          Para imprimir, use pelo menos 3 cm de lado e deixe uma margem branca ao redor do código.
        </p>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/admin/${slug}/qrcode.png`} download className={buttonVariants({ variant: "outline" })}>
            <Download aria-hidden />
            Baixar PNG
          </a>
          <a href={`/api/admin/${slug}/qrcode.pdf`} download className={buttonVariants({ variant: "outline" })}>
            <Download aria-hidden />
            Baixar PDF para imprimir
          </a>
        </div>
      </div>
    </div>
  );
}
