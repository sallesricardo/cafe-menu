import type { Menu } from "@/lib/menu";
import { formatCents } from "@/lib/money";
import { summarizeOptions } from "@/lib/items";

type Item = Menu["categories"][number]["items"][number];

/** Cardápio para o cliente final: mobile-first, categorias como âncoras, preços em reais. */
export function MenuView({ menu }: { menu: Menu }) {
  const categories = menu.categories.filter((c) => c.items.length > 0);
  return (
    <main className="mx-auto w-full max-w-xl px-4 pb-16 pt-6">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">{menu.cafe}</h1>
      </header>

      {categories.length === 0 ? (
        <p className="text-muted-foreground">O cardápio ainda está sendo montado.</p>
      ) : (
        <>
          <nav
            aria-label="Categorias"
            className="sticky top-0 z-10 -mx-4 mb-6 overflow-x-auto bg-background/95 px-4 py-3 backdrop-blur"
          >
            <ul className="flex gap-2">
              {categories.map((category) => (
                <li key={category.id}>
                  <a
                    href={`#c-${category.id}`}
                    className="inline-block whitespace-nowrap rounded-full border px-3 py-1 text-sm hover:bg-accent"
                  >
                    {category.name}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="grid gap-10">
            {categories.map((category) => (
              <section
                key={category.id}
                id={`c-${category.id}`}
                aria-labelledby={`h-${category.id}`}
                className="scroll-mt-20"
              >
                <h2 id={`h-${category.id}`} className="mb-3 text-lg font-semibold">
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
        </>
      )}
    </main>
  );
}

function MenuItemCard({ item }: { item: Item }) {
  const hasOptions = item.options.length > 0;
  return (
    <li className="flex gap-3 rounded-xl border bg-card p-3">
      {item.image_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- imagem do armazenamento, sem otimizador
        <img src={item.image_url} alt="" loading="lazy" className="size-20 shrink-0 rounded-lg object-cover" />
      ) : null}
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-medium">{item.name}</h3>
          <p className="shrink-0 font-medium tabular-nums">{formatCents(item.price_cents)}</p>
        </div>
        {item.description ? <p className="text-sm text-muted-foreground">{item.description}</p> : null}
        {hasOptions ? <p className="text-xs text-muted-foreground">{summarizeOptions(item.options)}</p> : null}
      </div>
    </li>
  );
}
