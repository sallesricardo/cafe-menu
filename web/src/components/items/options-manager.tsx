"use client";

import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type KeyboardEvent } from "react";

import { FormAlert } from "@/components/form-alert";
import { FormField, FormSelect } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api/client";
import type { ApiError } from "@/lib/api/errors";
import type { components } from "@/lib/api/schema";
import { unwrap } from "@/lib/api/unwrap";
import { localizedFieldMessages } from "@/lib/field-messages";
import { toApiError } from "@/lib/form-errors";
import { MAX_OPTIONS_PER_ITEM, type Option } from "@/lib/items";
import { centsToInput, formatCents, parsePrice } from "@/lib/money";

type OptionUpdate = components["schemas"]["OptionUpdate"];
type Kind = "size" | "addon";
const KIND_LABEL: Record<Kind, string> = { size: "Tamanho", addon: "Adicional" };

type Props = { slug: string; itemId: string; initial: Option[]; canManage: boolean };

export function OptionsManager({ slug, itemId, initial, canManage }: Props) {
  const router = useRouter();
  const [options, setOptions] = useState<Option[]>(initial);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [kind, setKind] = useState<Kind>("size");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [addErrors, setAddErrors] = useState<{ name?: string; price?: string }>({});
  const [adding, setAdding] = useState(false);

  const full = options.length >= MAX_OPTIONS_PER_ITEM;
  const path = { slug, item_id: itemId };

  function fail(caught: unknown): ApiError {
    const err = toApiError(caught);
    if (err.is("unauthenticated")) router.replace("/login?expired=1");
    return err;
  }

  async function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (adding || full) return;
    const cleanName = name.trim();
    const parsed = price.trim() === "" ? ({ ok: true, cents: 0 } as const) : parsePrice(price); // vazio = sem acréscimo
    const problems: { name?: string; price?: string } = {};
    if (!cleanName) problems.name = "Informe o nome";
    if (!parsed.ok) problems.price = parsed.message;
    setAddErrors(problems);
    setError(null);
    if (Object.keys(problems).length > 0 || !parsed.ok) return;

    setAdding(true);
    try {
      const created = await unwrap(
        api.POST("/admin/{slug}/items/{item_id}/options", {
          params: { path },
          body: { kind, name: cleanName, price_cents: parsed.cents },
        }),
      );
      setOptions((current) => [...current, created]); // a tela agrupa por tipo ao exibir
      setName("");
      setPrice("");
      setNotice(null);
    } catch (caught) {
      const err = fail(caught);
      if (err.is("option_name_taken")) setAddErrors({ name: err.message });
      else if (err.is("validation_error")) {
        const fields = localizedFieldMessages(err);
        setAddErrors({ name: fields.name, price: fields.price_cents });
      } else setError(err);
    } finally {
      setAdding(false);
    }
  }

  async function onUpdate(option: Option, changes: OptionUpdate): Promise<string | null> {
    try {
      const updated = await unwrap(
        api.PATCH("/admin/{slug}/items/{item_id}/options/{option_id}", {
          params: { path: { ...path, option_id: option.id } },
          body: changes,
        }),
      );
      setOptions((current) => current.map((o) => (o.id === option.id ? updated : o)));
      setNotice(null);
      return null;
    } catch (caught) {
      const err = fail(caught);
      if (err.is("option_not_found")) return gone(option.id);
      if (err.is("validation_error")) {
        const fields = localizedFieldMessages(err);
        return fields.name ?? fields.price_cents ?? err.message;
      }
      return err.message; // inclui option_name_taken
    }
  }

  async function onDelete(option: Option): Promise<string | null> {
    try {
      await unwrap(
        api.DELETE("/admin/{slug}/items/{item_id}/options/{option_id}", {
          params: { path: { ...path, option_id: option.id } },
        }),
      );
      setOptions((current) => current.filter((o) => o.id !== option.id));
      setNotice(null);
      return null;
    } catch (caught) {
      const err = fail(caught);
      return err.is("option_not_found") ? gone(option.id) : err.message;
    }
  }

  /** Opção que outra pessoa já excluiu: some da lista com um aviso, em vez de ficar travada. */
  function gone(id: string): null {
    setOptions((current) => current.filter((o) => o.id !== id));
    setNotice("Essa opção já não existe: foi excluída em outro lugar.");
    return null;
  }

  const groups: { kind: Kind; title: string }[] = [
    { kind: "size", title: "Tamanhos" },
    { kind: "addon", title: "Adicionais" },
  ];

  return (
    <div className="grid gap-5">
      <p className="text-sm text-muted-foreground">
        <strong className="font-medium text-foreground">Tamanho:</strong> o cliente escolhe um.{" "}
        <strong className="font-medium text-foreground">Adicional:</strong> escolhe quantos quiser. O valor da opção é{" "}
        <em>somado</em> ao preço do item.
      </p>

      {error ? <FormAlert title="Não foi possível concluir" error={error} /> : null}
      {notice ? (
        <Alert role="status">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      {options.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {canManage ? "Este item ainda não tem opções. Adicione abaixo." : "Este item não tem opções."}
        </p>
      ) : (
        groups.map(({ kind: groupKind, title }) => {
          const rows = options.filter((o) => o.kind === groupKind);
          if (rows.length === 0) return null;
          return (
            <section key={groupKind} aria-label={title} className="grid gap-2">
              <h3 className="text-sm font-medium">{title}</h3>
              <ul className="grid gap-2">
                {rows.map((option) => (
                  <OptionRow
                    key={option.id}
                    option={option}
                    canManage={canManage}
                    onUpdate={onUpdate}
                    onDelete={onDelete}
                  />
                ))}
              </ul>
            </section>
          );
        })
      )}

      {canManage ? (
        <form onSubmit={onAdd} className="grid gap-4 border-t pt-5" noValidate aria-label="Adicionar opção">
          <h3 className="text-sm font-medium">
            Adicionar opção{" "}
            <span className="font-normal text-muted-foreground">
              ({options.length}/{MAX_OPTIONS_PER_ITEM})
            </span>
          </h3>
          {full ? (
            <Alert role="status">
              <AlertDescription>Este item já tem o máximo de {MAX_OPTIONS_PER_ITEM} opções.</AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-[10rem_1fr_9rem]">
            <FormSelect
              id="option-kind"
              label="Tipo"
              value={kind}
              onChange={(e) => setKind(e.target.value as Kind)}
              disabled={adding || full}
            >
              <option value="size">{KIND_LABEL.size}</option>
              <option value="addon">{KIND_LABEL.addon}</option>
            </FormSelect>
            <FormField
              id="option-name"
              label="Nome"
              value={name}
              maxLength={60}
              placeholder={kind === "size" ? "Ex.: Grande" : "Ex.: Chantilly"}
              onChange={(e) => setName(e.target.value)}
              error={addErrors.name}
              disabled={adding || full}
            />
            <FormField
              id="option-price"
              label="Acréscimo (R$)"
              inputMode="decimal"
              value={price}
              placeholder="0,00"
              onChange={(e) => setPrice(e.target.value)}
              error={addErrors.price}
              disabled={adding || full}
            />
          </div>
          <Button type="submit" className="self-start" disabled={adding || full}>
            <Plus aria-hidden />
            {adding ? "Adicionando…" : "Adicionar opção"}
          </Button>
        </form>
      ) : null}
    </div>
  );
}

type RowProps = {
  option: Option;
  canManage: boolean;
  onUpdate: (option: Option, changes: OptionUpdate) => Promise<string | null>;
  onDelete: (option: Option) => Promise<string | null>;
};

function OptionRow({ option, canManage, onUpdate, onDelete }: RowProps) {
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
