import { describe, expect, it } from "vitest";

import type { Menu } from "./menu";
import { buildMenuMetadata, menuDescription, menuJsonLd, notFoundMetadata, priceText, safeJsonForScript } from "./seo";

const item = (id: string, name: string, price: number, description: string | null = null) => ({
  id,
  name,
  description,
  price_cents: price,
  options: [],
  image_url: null,
  available: true,
  featured: false,
});
const THEME = { primary_color: null, logo_url: null, cover_url: null };
const MENU: Menu = {
  cafe: "Café Central",
  slug: "cafe-central",
  theme: THEME,
  categories: [
    { id: "c1", name: "Cafés", items: [item("1", "Espresso", 800, "Curto"), item("2", "Latte", 1250)] },
    { id: "c2", name: "Doces", items: [] },
    { id: "c3", name: "Salgados", items: [item("3", "Coxinha", 900)] },
  ],
};

describe("priceText", () => {
  it.each([
    [0, "0.00"],
    [5, "0.05"],
    [800, "8.00"],
    [1250, "12.50"],
    [123456, "1234.56"],
  ])("%i centavos -> %s", (cents, text) => {
    expect(priceText(cents)).toBe(text);
  });
});

describe("menuDescription", () => {
  it("conta só as categorias e itens visíveis, no plural certo", () => {
    expect(menuDescription(MENU)).toBe("Cardápio de Café Central: 3 itens em 2 categorias, com preços e opções.");
  });

  it("singular para um item e uma categoria", () => {
    const one: Menu = { ...MENU, categories: [{ id: "c", name: "X", items: [item("1", "A", 100)] }] };
    expect(menuDescription(one)).toBe("Cardápio de Café Central: 1 item em 1 categoria, com preços e opções.");
  });

  it("cardápio sem itens tem texto próprio", () => {
    expect(menuDescription({ ...MENU, categories: [] })).toBe("Cardápio de Café Central. Em breve, os itens e preços.");
  });
});

describe("buildMenuMetadata", () => {
  it("canônica e título com o nome da cafeteria", () => {
    const m = buildMenuMetadata(MENU);
    expect(m.title).toBe("Café Central");
    expect(m.alternates?.canonical).toMatch(/\/cafe-central$/);
    expect(m.openGraph).toMatchObject({ type: "website", locale: "pt_BR", title: "Café Central" });
  });

  it("sem imagem: card simples e sem bloco de imagens", () => {
    const m = buildMenuMetadata(MENU);
    expect(m.openGraph).not.toHaveProperty("images", expect.anything());
    expect(m.twitter).toMatchObject({ card: "summary" });
  });

  it("capa tem prioridade e vira card grande; sem capa usa a logo", () => {
    const withCover = buildMenuMetadata({
      ...MENU,
      theme: { ...THEME, cover_url: "http://cdn/capa.png", logo_url: "http://cdn/logo.png" },
    });
    expect(withCover.openGraph?.images).toEqual([{ url: "http://cdn/capa.png", alt: "Capa de Café Central" }]);
    expect(withCover.twitter).toMatchObject({ card: "summary_large_image", images: ["http://cdn/capa.png"] });

    const logoOnly = buildMenuMetadata({ ...MENU, theme: { ...THEME, logo_url: "http://cdn/logo.png" } });
    expect(logoOnly.openGraph?.images).toEqual([{ url: "http://cdn/logo.png", alt: "Logo de Café Central" }]);
  });

  it("endereço inexistente não é indexado", () => {
    expect(notFoundMetadata.robots).toEqual({ index: false, follow: false });
  });
});

describe("menuJsonLd", () => {
  it("é um CafeOrCoffeeShop com o menu, as seções e os preços em BRL", () => {
    const ld = menuJsonLd(MENU) as {
      "@type": string;
      hasMenu: { hasMenuSection: { name: string; hasMenuItem: unknown[] }[] };
    };
    expect(ld["@type"]).toBe("CafeOrCoffeeShop");
    const sections = ld.hasMenu.hasMenuSection;
    expect(sections.map((s) => s.name)).toEqual(["Cafés", "Salgados"]); // categoria vazia fica de fora
    expect(sections[0].hasMenuItem).toEqual([
      {
        "@type": "MenuItem",
        name: "Espresso",
        description: "Curto",
        offers: { "@type": "Offer", price: "8.00", priceCurrency: "BRL", availability: "https://schema.org/InStock" },
      },
      {
        "@type": "MenuItem",
        name: "Latte",
        offers: { "@type": "Offer", price: "12.50", priceCurrency: "BRL", availability: "https://schema.org/InStock" },
      },
    ]);
  });

  it("item esgotado vira OutOfStock no schema.org", () => {
    const soldOut: Menu = {
      ...MENU,
      categories: [{ id: "c", name: "X", items: [{ ...item("9", "Torta", 500), available: false }] }],
    };
    const offer = (
      menuJsonLd(soldOut) as { hasMenu: { hasMenuSection: { hasMenuItem: { offers: { availability: string } }[] }[] } }
    ).hasMenu.hasMenuSection[0].hasMenuItem[0].offers;
    expect(offer.availability).toBe("https://schema.org/OutOfStock");
  });

  it("sem imagem não tem o campo image", () => {
    expect(menuJsonLd(MENU)).not.toHaveProperty("image");
  });
});

describe("safeJsonForScript", () => {
  it("um nome com </script> não consegue fechar o bloco", () => {
    const menu = { ...MENU, cafe: "Mal</script><script>alert(1)</script>" };
    const text = safeJsonForScript(menuJsonLd(menu));
    expect(text).not.toContain("</script>");
    expect(text).not.toContain("<");
    expect(text).toContain("\\u003c/script\\u003e");
  });

  it("o resultado continua sendo JSON válido e com o valor original", () => {
    const value = { name: "Café & <cia>\u2028" };
    expect(JSON.parse(safeJsonForScript(value))).toEqual(value);
  });
});
