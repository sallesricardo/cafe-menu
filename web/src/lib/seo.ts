import type { Metadata } from "next";

import type { Menu } from "./menu";
import { SITE_NAME, SITE_URL } from "./site";

type Category = Menu["categories"][number];

/** Só categorias com item entram no SEO: categoria vazia não aparece no cardápio público. */
export function visibleCategories(menu: Menu): Category[] {
  return menu.categories.filter((category) => category.items.length > 0);
}

export function menuUrl(slug: string): string {
  return `${SITE_URL}/${slug.toLowerCase()}`;
}

/** "Café X: 12 itens em 3 categorias, com preços." Sem preço no texto de busca, só contagem. */
export function menuDescription(menu: Menu): string {
  const categories = visibleCategories(menu);
  const items = categories.reduce((total, category) => total + category.items.length, 0);
  if (items === 0) return `Cardápio de ${menu.cafe}. Em breve, os itens e preços.`;
  const itemWord = items === 1 ? "item" : "itens";
  const categoryWord = categories.length === 1 ? "categoria" : "categorias";
  return `Cardápio de ${menu.cafe}: ${items} ${itemWord} em ${categories.length} ${categoryWord}, com preços e opções.`;
}

/** Metadados da página pública: título, descrição, canônica e pré-visualização de compartilhamento. */
export function buildMenuMetadata(menu: Menu): Metadata {
  const url = menuUrl(menu.slug);
  const description = menuDescription(menu);
  const picture = menu.theme.cover_url ?? menu.theme.logo_url;
  const images = picture
    ? [{ url: picture, alt: menu.theme.cover_url ? `Capa de ${menu.cafe}` : `Logo de ${menu.cafe}` }]
    : undefined;

  return {
    title: menu.cafe,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "pt_BR",
      url,
      title: menu.cafe,
      description,
      images,
    },
    twitter: {
      card: images ? "summary_large_image" : "summary",
      title: menu.cafe,
      description,
      images: images?.map((image) => image.url),
    },
  };
}

/** Metadados de um endereço que não existe: a página existe mas não deve ser indexada. */
export const notFoundMetadata: Metadata = {
  title: "Cardápio não encontrado",
  robots: { index: false, follow: false },
};

/** Preço em centavos para o padrão schema.org (texto "12.50", sem ponto flutuante). */
export function priceText(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

/**
 * Dados estruturados (schema.org) do cardápio: a cafeteria e o menu, com seções e preços em BRL.
 * Os buscadores usam isso para mostrar preços e itens nos resultados.
 */
export function menuJsonLd(menu: Menu): Record<string, unknown> {
  const url = menuUrl(menu.slug);
  const picture = menu.theme.cover_url ?? menu.theme.logo_url;
  return {
    "@context": "https://schema.org",
    "@type": "CafeOrCoffeeShop",
    name: menu.cafe,
    url,
    ...(picture ? { image: picture } : {}),
    hasMenu: {
      "@type": "Menu",
      name: `Cardápio de ${menu.cafe}`,
      url,
      hasMenuSection: visibleCategories(menu).map((category) => ({
        "@type": "MenuSection",
        name: category.name,
        hasMenuItem: category.items.map((item) => ({
          "@type": "MenuItem",
          name: item.name,
          ...(item.description ? { description: item.description } : {}),
          offers: {
            "@type": "Offer",
            price: priceText(item.price_cents),
            priceCurrency: "BRL",
            availability: item.available ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
          },
        })),
      })),
    },
  };
}

/**
 * JSON seguro para dentro de <script>. Nome de item com "</script>" ou "<!--" quebraria o bloco e
 * abriria uma brecha de XSS; por isso os caracteres perigosos viram escapes Unicode.
 */
export function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
