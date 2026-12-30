import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  // base das URLs relativas (canônica, Open Graph e imagens) é o endereço público do sistema
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_NAME, template: `%s | ${SITE_NAME}` },
  description: "Cardápio digital multi-cafeteria: painel para a equipe e cardápio público por link e QR code.",
  openGraph: { siteName: SITE_NAME, locale: "pt_BR", type: "website" },
};

// Fontes do pacote `geist` (servidas pelo próprio site): o build não depende de rede externa.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
