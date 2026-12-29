"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, ChevronDown, ChevronUp, GripVertical, Pencil, Trash2, X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { components } from "@/lib/api/schema";
import { cn } from "@/lib/utils";

export type Category = components["schemas"]["CategoryOut"];

/** Resultado de uma ação que o gerenciador executa na API: `error` é a mensagem para mostrar na linha. */
export type RowResult = { error?: string };

type Props = {
  category: Category;
  index: number;
  total: number;
  canManage: boolean;
  locked: boolean; // há uma ordem sendo salva: renomear e excluir esperam
  onMove: (id: string, delta: -1 | 1) => void;
  onRename: (id: string, name: string) => Promise<RowResult>;
  onDelete: (id: string) => Promise<RowResult>;
};

export function CategoryRow({ category, index, total, canManage, locked, onMove, onRename, onDelete }: Props) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: category.id,
    disabled: !canManage,
  });
  const [mode, setMode] = useState<"view" | "edit" | "confirm">("view");
  const [draft, setDraft] = useState(category.name);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const busy = pending || locked;

  function startEdit() {
    setDraft(category.name);
    setMessage(null);
    setMode("edit");
  }

  async function saveEdit() {
    const name = draft.trim();
    if (name === category.name) return setMode("view"); // nada mudou: nem chama a API
    if (!name) return setMessage("Informe um nome");
    setPending(true);
    const result = await onRename(category.id, name);
    setPending(false);
    if (result.error) setMessage(result.error);
    else setMode("view");
  }

  async function confirmDelete() {
    setPending(true);
    const result = await onDelete(category.id);
    setPending(false);
    if (result.error) {
      setMessage(result.error);
      setMode("view");
    }
    // sem erro: a linha some da lista e este componente é desmontado
  }

  function onEditKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      void saveEdit();
    } else if (event.key === "Escape") {
      setMode("view");
      setMessage(null);
    }
  }

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("rounded-lg border bg-card", isDragging && "relative z-10 opacity-90 shadow-md")}
    >
      <div className="flex items-center gap-2 p-2">
        {canManage ? (
          <button
            ref={setActivatorNodeRef}
            type="button"
            aria-label={`Arrastar ${category.name}`}
            className="cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-accent active:cursor-grabbing"
            {...attributes}
            {...listeners}
          >
            <GripVertical className="size-4" aria-hidden />
          </button>
        ) : null}

        <div className="min-w-0 flex-1">
          {mode === "edit" ? (
            <Input
              autoFocus
              value={draft}
              maxLength={60}
              aria-label={`Novo nome para ${category.name}`}
              aria-invalid={message ? true : undefined}
              disabled={pending}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onEditKeyDown}
            />
          ) : (
            <span className="block truncate font-medium">{category.name}</span>
          )}
        </div>

        {canManage && mode === "view" ? (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Mover ${category.name} para cima`}
              disabled={index === 0}
              onClick={() => onMove(category.id, -1)}
            >
              <ChevronUp />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Mover ${category.name} para baixo`}
              disabled={index === total - 1}
              onClick={() => onMove(category.id, 1)}
            >
              <ChevronDown />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Renomear ${category.name}`}
              disabled={busy}
              onClick={startEdit}
            >
              <Pencil />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Excluir ${category.name}`}
              disabled={busy}
              onClick={() => {
                setMessage(null);
                setMode("confirm");
              }}
            >
              <Trash2 />
            </Button>
          </div>
        ) : null}

        {mode === "edit" ? (
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              onClick={() => void saveEdit()}
              disabled={busy}
              aria-label={`Salvar nome de ${category.name}`}
            >
              <Check />
              Salvar
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={pending}
              onClick={() => {
                setMode("view");
                setMessage(null);
              }}
            >
              <X />
              Cancelar
            </Button>
          </div>
        ) : null}
      </div>

      {mode === "confirm" ? (
        <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2 text-sm">
          <span className="mr-auto">Excluir “{category.name}”?</span>
          <Button variant="destructive" size="sm" disabled={busy} onClick={() => void confirmDelete()}>
            {pending ? "Excluindo…" : "Confirmar exclusão"}
          </Button>
          <Button variant="outline" size="sm" disabled={pending} onClick={() => setMode("view")}>
            Cancelar
          </Button>
        </div>
      ) : null}

      {message ? (
        <p role="alert" className="border-t px-3 py-2 text-sm text-destructive">
          {message}
        </p>
      ) : null}
    </li>
  );
}
