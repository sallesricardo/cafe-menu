"use client";

import { Check, Pencil, Trash2, X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { components } from "@/lib/api/schema";
import type { Option } from "@/lib/items";
import { centsToInput, formatCents, parsePrice } from "@/lib/money";

type OptionUpdate = components["schemas"]["OptionUpdate"];

export type RowProps = {
  option: Option;
  canManage: boolean;
  onUpdate: (option: Option, changes: OptionUpdate) => Promise<string | null>;
  onDelete: (option: Option) => Promise<string | null>;
};

export function OptionRow({ option, canManage, onUpdate, onDelete }: RowProps) {
  const [mode, setMode] = useState<"view" | "edit" | "confirm">("view");
  const [name, setName] = useState(option.name);
  const [price, setPrice] = useState(centsToInput(option.price_cents));
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function startEdit() {
    setName(option.name);
    setPrice(centsToInput(option.price_cents));
    setMessage(null);
    setMode("edit");
  }

  async function save() {
    const cleanName = name.trim();
    const parsed = price.trim() === "" ? ({ ok: true, cents: 0 } as const) : parsePrice(price);
    if (!cleanName) return setMessage("Informe o nome");
    if (!parsed.ok) return setMessage(parsed.message);

    const changes: OptionUpdate = {};
    if (cleanName !== option.name) changes.name = cleanName;
    if (parsed.cents !== option.price_cents) changes.price_cents = parsed.cents;
    if (Object.keys(changes).length === 0) return setMode("view"); // nada mudou: nem chama a API

    setPending(true);
    const problem = await onUpdate(option, changes);
    setPending(false);
    if (problem) setMessage(problem);
    else setMode("view");
  }

  async function remove() {
    setPending(true);
    const problem = await onDelete(option);
    setPending(false);
    if (problem) {
      setMessage(problem);
      setMode("view");
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      void save();
    } else if (event.key === "Escape") {
      setMode("view");
      setMessage(null);
    }
  }

  return (
    <li className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-2 p-2">
        {mode === "edit" ? (
          <>
            <Input
              autoFocus
              className="min-w-40 flex-1"
              aria-label={`Novo nome para ${option.name}`}
              value={name}
              maxLength={60}
              disabled={pending}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={onKeyDown}
            />
            <Input
              className="w-28"
              inputMode="decimal"
              aria-label={`Novo acréscimo de ${option.name}`}
              value={price}
              disabled={pending}
              onChange={(e) => setPrice(e.target.value)}
              onKeyDown={onKeyDown}
            />
            <Button size="sm" aria-label={`Salvar ${option.name}`} disabled={pending} onClick={() => void save()}>
              <Check />
              Salvar
            </Button>
            <Button variant="outline" size="sm" disabled={pending} onClick={() => setMode("view")}>
              <X />
              Cancelar
            </Button>
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate font-medium">{option.name}</span>
            <span className="text-sm text-muted-foreground">
              {option.price_cents > 0 ? `+ ${formatCents(option.price_cents)}` : "Sem acréscimo"}
            </span>
            {canManage ? (
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Editar ${option.name}`}
                  disabled={pending}
                  onClick={startEdit}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Excluir ${option.name}`}
                  disabled={pending}
                  onClick={() => {
                    setMessage(null);
                    setMode("confirm");
                  }}
                >
                  <Trash2 />
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>

      {mode === "confirm" ? (
        <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2 text-sm">
          <span className="mr-auto">Excluir “{option.name}”?</span>
          <Button variant="destructive" size="sm" disabled={pending} onClick={() => void remove()}>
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
