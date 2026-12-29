"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";

import { FormAlert } from "@/components/form-alert";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api/client";
import type { ApiError } from "@/lib/api/errors";
import { unwrap } from "@/lib/api/unwrap";
import { localizedFieldMessages } from "@/lib/field-messages";
import { toApiError } from "@/lib/form-errors";
import { applyDragEnd, moveItem } from "@/lib/reorder";

import { CategoryRow, type Category, type RowResult } from "./category-row";

type Props = { slug: string; initial: Category[]; canManage: boolean };

export function CategoryManager({ slug, initial, canManage }: Props) {
  const router = useRouter();
  const [items, setItems] = useState<Category[]>(initial);
  const itemsRef = useRef(items); // a ordem "de agora", para encadear movimentos rápidos
  const [saving, setSaving] = useState(0); // ordens ainda sendo salvas
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const [createName, setCreateName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Salvamento da ordem: um de cada vez, na ordem em que o usuário mexeu.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const inflight = useRef(0);
  const failure = useRef<ApiError | null>(null);

  const sensors = useSensors(
    // distância mínima: um clique nos botões da linha não vira arrasto
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const locked = saving > 0;

  function setList(next: Category[]) {
    itemsRef.current = next;
    setItems(next);
  }

  /** Qualquer 401 vindo da API significa sessão expirada: leva ao login com o aviso. */
  function fail(caught: unknown): ApiError {
    const err = toApiError(caught);
    if (err.is("unauthenticated")) router.replace("/login?expired=1");
    return err;
  }

  /** Busca a lista de novo na API (usado depois de uma falha, para a tela mostrar a verdade). */
  async function reload() {
    try {
      setList(await unwrap(api.GET("/admin/{slug}/categories", { params: { path: { slug } } })));
    } catch (caught) {
      setError(fail(caught));
    }
  }

  async function resync(cause: ApiError) {
    if (cause.is("invalid_order")) setNotice("A lista foi alterada em outro lugar. Atualizamos para a ordem atual.");
    else setError(cause);
    await reload();
  }

  function commitOrder(next: Category[], movedId: string) {
    const position = next.findIndex((c) => c.id === movedId) + 1;
    const moved = next[position - 1];
    setAnnouncement(`${moved.name} movida para a posição ${position} de ${next.length}.`);
    setList(next); // a tela muda na hora; a API confirma depois
    setError(null);
    setNotice(null);

    const ids = next.map((c) => c.id);
    inflight.current += 1;
    setSaving(inflight.current);
    queue.current = queue.current.then(async () => {
      if (!failure.current) {
        try {
          await unwrap(api.PUT("/admin/{slug}/categories/order", { params: { path: { slug } }, body: { ids } }));
        } catch (caught) {
          failure.current = fail(caught); // as próximas da fila não são enviadas: partiriam de uma ordem que falhou
        }
      }
      inflight.current -= 1;
      setSaving(inflight.current);
      if (inflight.current === 0 && failure.current) {
        const cause = failure.current;
        failure.current = null;
        await resync(cause);
      }
    });
  }

  function onMove(id: string, delta: -1 | 1) {
    const from = itemsRef.current.findIndex((c) => c.id === id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= itemsRef.current.length) return;
    commitOrder(moveItem(itemsRef.current, from, to), id);
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const next = applyDragEnd(itemsRef.current, String(active.id), over ? String(over.id) : null);
    if (next) commitOrder(next, String(active.id));
  }

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating || locked) return;
    const name = createName.trim();
    if (!name) return setCreateError("Informe um nome");
    setCreating(true);
    setCreateError(null);
    setError(null);
    try {
      const created = await unwrap(
        api.POST("/admin/{slug}/categories", { params: { path: { slug } }, body: { name } }),
      );
      setList([...itemsRef.current, created]);
      setCreateName("");
      setNotice(null);
    } catch (caught) {
      const err = fail(caught);
      if (err.is("category_name_taken")) setCreateError(err.message);
      else if (err.is("validation_error")) setCreateError(localizedFieldMessages(err).name ?? err.message);
      else setError(err);
    } finally {
      setCreating(false);
    }
  }

  /** Categoria que já não existe na API (outra pessoa a excluiu): some da lista em vez de ficar travada. */
  function forget(id: string) {
    setList(itemsRef.current.filter((c) => c.id !== id));
    setNotice("Essa categoria já não existe: foi excluída em outro lugar.");
  }

  async function onRename(id: string, name: string): Promise<RowResult> {
    try {
      const updated = await unwrap(
        api.PATCH("/admin/{slug}/categories/{category_id}", {
          params: { path: { slug, category_id: id } },
          body: { name },
        }),
      );
      setList(itemsRef.current.map((c) => (c.id === id ? updated : c)));
      setNotice(null);
      return {};
    } catch (caught) {
      const err = fail(caught);
      if (err.is("category_not_found")) {
        forget(id);
        return {};
      }
      if (err.is("validation_error")) return { error: localizedFieldMessages(err).name ?? err.message };
      return { error: err.message };
    }
  }

  async function onDelete(id: string): Promise<RowResult> {
    try {
      await unwrap(
        api.DELETE("/admin/{slug}/categories/{category_id}", { params: { path: { slug, category_id: id } } }),
      );
      setList(itemsRef.current.filter((c) => c.id !== id));
      setNotice(null);
      return {};
    } catch (caught) {
      const err = fail(caught);
      if (err.is("category_not_found")) {
        forget(id);
        return {};
      }
      return { error: err.message }; // inclui category_not_empty: "mova ou exclua os itens antes"
    }
  }

  const nameOf = (id: string | number) => itemsRef.current.find((c) => c.id === id)?.name ?? "Categoria";
  const positionOf = (id: string | number) => itemsRef.current.findIndex((c) => c.id === id) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Pegou ${nameOf(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over ? `${nameOf(active.id)} está sobre a posição ${positionOf(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? `${nameOf(active.id)} solto na posição ${positionOf(over.id)} de ${itemsRef.current.length}.`
        : `${nameOf(active.id)} solto fora da lista.`,
    onDragCancel: ({ active }) => `Movimento de ${nameOf(active.id)} cancelado.`,
  };

  return (
    <div className="grid gap-4">
      {!canManage ? (
        <Alert role="status">
          <AlertDescription>
            Você tem acesso somente leitura. Donos e administradores gerenciam as categorias.
          </AlertDescription>
        </Alert>
      ) : null}
      {error ? <FormAlert title="Não foi possível concluir" error={error} /> : null}
      {notice ? (
        <Alert role="status">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {canManage ? "Nenhuma categoria ainda. Crie a primeira abaixo." : "Nenhuma categoria cadastrada."}
        </p>
      ) : (
        <DndContext
          id="categories-dnd" // id fixo: sem ele o dnd-kit gera ids diferentes no servidor e no navegador
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
          accessibility={{
            announcements,
            screenReaderInstructions: {
              draggable:
                "Para reordenar, aperte espaço, use as setas para mover e aperte espaço de novo para soltar. Esc cancela.",
            },
          }}
        >
          <SortableContext items={items.map((c) => c.id)} strategy={verticalListSortingStrategy}>
            <ul className="grid gap-2" aria-label="Categorias">
              {items.map((category, index) => (
                <CategoryRow
                  key={category.id}
                  category={category}
                  index={index}
                  total={items.length}
                  canManage={canManage}
                  locked={locked}
                  onMove={onMove}
                  onRename={onRename}
                  onDelete={onDelete}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {locked ? <p className="text-xs text-muted-foreground">Salvando a ordem…</p> : null}

      {canManage ? (
        <form onSubmit={onCreate} className="grid gap-2" noValidate>
          <Label htmlFor="new-category">Nova categoria</Label>
          <div className="flex gap-2">
            <Input
              id="new-category"
              value={createName}
              maxLength={60}
              placeholder="Ex.: Cafés quentes"
              aria-invalid={createError ? true : undefined}
              aria-describedby={createError ? "new-category-error" : undefined}
              disabled={creating}
              onChange={(event) => setCreateName(event.target.value)}
            />
            <Button type="submit" disabled={creating || locked}>
              <Plus aria-hidden />
              {creating ? "Adicionando…" : "Adicionar"}
            </Button>
          </div>
          {createError ? (
            <p id="new-category-error" className="text-sm text-destructive">
              {createError}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
