// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import "@/test/dom";
import type { Menu } from "@/lib/menu";

import { MenuView } from "./menu-view";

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
const NO_THEME = { primary_color: null, logo_url: null, cover_url: null };
const MENU: Menu = {
  cafe: "Café Central",
  slug: "cafe-central",
  theme: NO_THEME,
  categories: [
    { id: "c1", name: "Cafés", items: [item("1", "Espresso", 800), item("2", "Latte", 1000, "Com leite vaporizado")] },
    { id: "c2", name: "Salgados", items: [item("3", "Pão de queijo", 600, "Mineiro")] },
  ],
};
const EMPTY: Menu = { ...MENU, categories: [{ id: "c9", name: "Vazia", items: [] }] };
const BRANDED: Menu = {
  ...MENU,
  theme: {
    primary_color: "#8b5e3c",
    logo_url: "http://cdn/logo.png",
    cover_url: "http://cdn/capa.png",
  },
};

const search = (text: string) => screen.getByRole("searchbox", { name: "Buscar no cardápio" });
const names = () => screen.queryAllByRole("heading", { level: 3 }).map((h) => h.textContent);

describe("MenuView", () => {
  it("mostra o nome da cafeteria, as categorias e os itens com preço em reais", () => {
    render(<MenuView menu={MENU} />);
    expect(screen.getByRole("heading", { level: 1, name: "Café Central" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Categorias" })).toBeInTheDocument();
    expect(names()).toEqual(["Espresso", "Latte", "Pão de queijo"]);
    expect(screen.getByText("R$ 8,00")).toBeInTheDocument();
  });

  it("busca filtra os itens e mantém só as categorias com resultado", async () => {
    const user = userEvent.setup();
    render(<MenuView menu={MENU} />);

    await user.type(search("x"), "pao");

    expect(names()).toEqual(["Pão de queijo"]);
    expect(screen.queryByRole("heading", { level: 2, name: "Cafés" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 item encontrado");
  });

  it("encontra pela descrição, sem diferenciar acento nem caixa", async () => {
    const user = userEvent.setup();
    render(<MenuView menu={MENU} />);
    await user.type(search("x"), "VAPORIZADO");
    expect(names()).toEqual(["Latte"]);
  });

  it("contagem no plural e mensagem quando nada casa", async () => {
    const user = userEvent.setup();
    render(<MenuView menu={MENU} />);

    await user.type(search("x"), "e");
    expect(screen.getByRole("status")).toHaveTextContent(/\d+ itens encontrados/);

    await user.clear(search("x"));
    await user.type(search("x"), "sushi");
    expect(screen.getByRole("status")).toHaveTextContent("Nenhum item encontrado para “sushi”");
    expect(screen.getByText("Tente outra palavra.")).toBeInTheDocument();
    expect(names()).toEqual([]);
  });

  it("enquanto busca, a navegação por categorias some (só faria sentido com a lista completa)", async () => {
    const user = userEvent.setup();
    render(<MenuView menu={MENU} />);
    expect(screen.getByRole("navigation", { name: "Categorias" })).toBeInTheDocument();
    await user.type(search("x"), "latte");
    expect(screen.queryByRole("navigation", { name: "Categorias" })).not.toBeInTheDocument();
  });

  it("botão limpar e a tecla Escape devolvem a lista completa", async () => {
    const user = userEvent.setup();
    render(<MenuView menu={MENU} />);

    await user.type(search("x"), "latte");
    await user.click(screen.getByRole("button", { name: "Limpar busca" }));
    expect(names()).toHaveLength(3);

    await user.type(search("x"), "latte{Escape}");
    expect(search("x")).toHaveValue("");
    expect(names()).toHaveLength(3);
  });

  it("sem categorias com itens, avisa que o cardápio está sendo montado (sem campo de busca)", () => {
    render(<MenuView menu={EMPTY} />);
    expect(screen.getByText("O cardápio ainda está sendo montado.")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("o campo de busca tem tamanho de fonte de 16 px (sem zoom no iPhone)", () => {
    render(<MenuView menu={MENU} />);
    expect(search("x").className).toContain("text-base");
  });

  it("cada categoria é uma seção rotulada pelo próprio título", () => {
    render(<MenuView menu={MENU} />);
    const cafes = screen.getByRole("region", { name: "Cafés" });
    expect(within(cafes).getAllByRole("heading", { level: 3 })).toHaveLength(2);
  });

  it("sem tema, não aplica cor da marca e não mostra capa nem logo", () => {
    const { container } = render(<MenuView menu={MENU} />);
    expect(container.querySelector("main")?.style.getPropertyValue("--brand")).toBe("");
    expect(screen.queryByAltText(/Capa de|Logo de/)).not.toBeInTheDocument();
  });

  it("com tema, aplica a cor, mostra capa e logo e colore as categorias", () => {
    const { container } = render(<MenuView menu={BRANDED} />);
    const main = container.querySelector("main") as HTMLElement;
    expect(main.style.getPropertyValue("--brand")).toBe("#8b5e3c");
    expect(main.style.getPropertyValue("--brand-foreground")).toBe("#ffffff");
    expect(screen.getByAltText("Capa de Café Central")).toBeInTheDocument();
    expect(screen.getByAltText("Logo de Café Central")).toBeInTheDocument();
    const chip = screen.getByRole("link", { name: "Cafés" });
    expect(chip.className).toContain("bg-[var(--brand)]");
  });

  it("a capa e a logo são opcionais: só a cor, sem imagens", () => {
    const { container } = render(
      <MenuView menu={{ ...BRANDED, theme: { primary_color: "#123456", logo_url: null, cover_url: null } }} />,
    );
    expect((container.querySelector("main") as HTMLElement).style.getPropertyValue("--brand")).toBe("#123456");
    expect(screen.queryByAltText(/Capa de|Logo de/)).not.toBeInTheDocument();
  });

  const WITH_STATUS: Menu = {
    ...MENU,
    categories: [
      {
        id: "c1",
        name: "Cafés",
        items: [
          { ...item("1", "Espresso", 800), featured: true },
          { ...item("2", "Latte", 1000), available: false },
        ],
      },
      { id: "c2", name: "Salgados", items: [{ ...item("3", "Pão de queijo", 600), featured: true }] },
    ],
  };

  it("mostra a seção de destaques no topo, com os itens em destaque de todas as categorias", () => {
    render(<MenuView menu={WITH_STATUS} />);
    const destaques = screen.getByRole("region", { name: "Destaques" });
    expect(
      within(destaques)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent?.replace("Esgotado", "").trim()),
    ).toEqual(["Espresso", "Pão de queijo"]);
    expect(screen.getByRole("link", { name: "Destaques" })).toHaveAttribute("href", "#c-destaques");
  });

  it("sem nenhum destaque, não há seção nem chip de destaques", () => {
    render(<MenuView menu={MENU} />);
    expect(screen.queryByRole("region", { name: "Destaques" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Destaques" })).not.toBeInTheDocument();
  });

  it("item esgotado continua listado, com o selo", () => {
    render(<MenuView menu={WITH_STATUS} />);
    const cafes = screen.getByRole("region", { name: "Cafés" });
    expect(within(cafes).getByRole("heading", { level: 3, name: /Latte/ })).toBeInTheDocument();
    expect(within(cafes).getByText("Esgotado")).toBeInTheDocument();
    expect(within(cafes).queryByText("Esgotado", { selector: "h3 *" })).toBeInTheDocument();
  });

  it("durante a busca a seção de destaques some, e a busca encontra o item esgotado", async () => {
    const user = userEvent.setup();
    render(<MenuView menu={WITH_STATUS} />);
    await user.type(search("x"), "latte");
    expect(screen.queryByRole("region", { name: "Destaques" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: /Latte/ })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 item encontrado");
  });
});
