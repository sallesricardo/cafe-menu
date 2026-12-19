import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Cardápio para cafeterias", template: "%s | Cardápio para cafeterias" },
  description: "Cardápio digital multi-cafeteria: painel para a equipe e cardápio público por link e QR code.",
};

// Fontes do pacote `geist` (servidas pelo próprio site): o build não depende de rede externa.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
