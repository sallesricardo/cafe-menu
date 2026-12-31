"use client";

import { Search, X } from "lucide-react";
import { useId, useMemo, useState, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { brandStyle } from "@/lib/brand";
import { summarizeOptions } from "@/lib/items";
import type { Menu } from "@/lib/menu";
import { countItems, featuredItems, filterCategories, normalizeText } from "@/lib/menu-search";
import { formatCents } from "@/lib/money";

type Item = Menu["categories"][number]["items"][number];

/**
 * Cardápio para o cliente final. Mobile-first: uma coluna, toque de 44 px, busca fixa no topo
 * com as categorias. Recebe o cardápio já carregado pelo servidor (em cache), então o HTML inicial
 * já traz tudo; a busca só filtra o que está na tela.
 */
export function MenuView({ menu }: { menu: Menu }) {
  const [query, setQuery] = useState("");
  const searchId = useId();
  const allCategories = useMemo(() => menu.categories.filter((c) => c.items.length > 0), [menu]);
  const shown = useMemo(() => filterCategories(allCategories, query), [allCategories, query]);
  const featured = useMemo(() => featuredItems(allCategories), [allCategories]);

  const searching = normalizeText(query) !== "";
  const style = brandStyle(menu.theme.primary_color);
  const branded = style !== undefined;
  const found = countItems(shown);
  const hasAnything = allCategories.length > 0;
  // Destaques some durante a busca: a busca mostra só o que casa, em ordem de categoria
  const showFeatured = !searching && featured.length > 0;

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") setQuery("");
  }

  return (
    <main className="mx-auto w-full max-w-xl px-4 pb-16" style={style}>
      {menu.theme.cover_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- capa do armazenamento, sem otimizador
        <img
          src={menu.theme.cover_url}
          alt={`Capa de ${menu.cafe}`}
          className="mt-4 aspect-[16/7] w-full rounded-xl object-cover"
        />
      ) : null}
      {branded ? <div className="mt-4 h-1 rounded-full bg-[var(--brand)]" aria-hidden /> : null}
      <header className="flex items-center gap-3 pb-4 pt-6">
        {menu.theme.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- logo do armazenamento, sem otimizador
          <img
            src={menu.theme.logo_url}
            alt={`Logo de ${menu.cafe}`}
            className="size-14 shrink-0 rounded-full border object-cover"
          />
        ) : null}
        <h1 className="text-2xl font-semibold tracking-tight">{menu.cafe}</h1>
      </header>

      {!hasAnything ? (
        <p className="text-muted-foreground">O cardápio ainda está sendo montado.</p>
      ) : (
        <>
          <div className="sticky top-0 z-10 -mx-4 bg-background/95 px-4 pb-3 pt-2 backdrop-blur">
            <div className="relative">
              <label htmlFor={searchId} className="sr-only">
                Buscar no cardápio
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              {/* text-base (16 px): abaixo disso o iPhone aplica zoom ao focar o campo */}
              <input
                id={searchId}
                type="search"
                inputMode="search"
                autoComplete="off"
                placeholder="Buscar pelo nome ou descrição"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onSearchKeyDown}
                className="flex h-11 w-full appearance-none rounded-md [&::-webkit-search-cancel-button]:appearance-none border border-input bg-background pl-9 pr-10 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              />
              {query ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 size-9 -translate-y-1/2"
                  aria-label="Limpar busca"
                  onClick={() => setQuery("")}
                >
                  <X aria-hidden />
                </Button>
              ) : null}
            </div>

            {searching ? (
              <p role="status" aria-live="polite" className="mt-2 text-sm text-muted-foreground">
                {found === 0
                  ? `Nenhum item encontrado para “${query.trim()}”`
                  : found === 1
                    ? "1 item encontrado"
                    : `${found} itens encontrados`}
              </p>
            ) : null}

            {shown.length > 0 && !searching ? (
              <nav aria-label="Categorias" className="-mx-4 mt-2 overflow-x-auto px-4">
                <ul className="flex gap-2 pb-1">
                  {showFeatured ? (
                    <li>
                      <a
                        href="#c-destaques"
                        className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-4 text-sm ${
                          branded ? "bg-[var(--brand)] text-[var(--brand-foreground)]" : "border hover:bg-accent"
                        }`}
                      >
                        Destaques
                      </a>
                    </li>
                  ) : null}
                  {shown.map((category) => (
                    <li key={category.id}>
                      <a
                        href={`#c-${category.id}`}
                        className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-4 text-sm ${
                          branded ? "bg-[var(--brand)] text-[var(--brand-foreground)]" : "border hover:bg-accent"
                        }`}
                      >
                        {category.name}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            ) : null}
          </div>

          {shown.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground">Tente outra palavra.</p>
          ) : (
            <div className="grid gap-10 pt-2">
              {showFeatured ? (
                <section id="c-destaques" aria-labelledby="h-destaques" className="scroll-mt-40">
                  <h2
                    id="h-destaques"
                    className={`mb-3 text-lg font-semibold ${branded ? "border-b-2 border-[var(--brand)] pb-1" : ""}`}
                  >
                    Destaques
                  </h2>
                  <ul className="grid gap-3">
                    {featured.map((item) => (
                      <MenuItemCard key={`destaque-${item.id}`} item={item} />
                    ))}
                  </ul>
                </section>
              ) : null}
              {shown.map((category) => (
                <section
                  key={category.id}
                  id={`c-${category.id}`}
                  aria-labelledby={`h-${category.id}`}
                  className="scroll-mt-40"
                >
                  <h2
                    id={`h-${category.id}`}
                    className={`mb-3 text-lg font-semibold ${branded ? "border-b-2 border-[var(--brand)] pb-1" : ""}`}
                  >
                    {category.name}
                  </h2>
                  <ul className="grid gap-3">
                    {category.items.map((item) => (
                      <MenuItemCard key={item.id} item={item} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}

function MenuItemCard({ item }: { item: Item }) {
  const hasOptions = item.options.length > 0;
  // Esgotado continua na lista, com o selo: o cliente vê que existe, mas não pode pedir
  const soldOut = !item.available;
  return (
    <li className="flex gap-3 rounded-xl border bg-card p-3">
      {item.image_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- imagem do armazenamento, sem otimizador
        <img src={item.image_url} alt="" loading="lazy" className="size-20 shrink-0 rounded-lg object-cover" />
      ) : null}
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-medium">
            {item.name}
            {soldOut ? (
              <span className="ml-2 rounded-full bg-muted px-2 py-0.5 align-middle text-xs font-normal text-muted-foreground">
                Esgotado
              </span>
            ) : null}
          </h3>
          <p className="shrink-0 font-medium tabular-nums">{formatCents(item.price_cents)}</p>
        </div>
        {item.description ? <p className="text-sm text-muted-foreground">{item.description}</p> : null}
        {hasOptions ? <p className="text-xs text-muted-foreground">{summarizeOptions(item.options)}</p> : null}
      </div>
    </li>
  );
}
