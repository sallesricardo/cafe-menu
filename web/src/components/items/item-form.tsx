"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { FormAlert } from "@/components/form-alert";
import { FormField, FormSelect, FormTextarea } from "@/components/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";
import type { ApiError } from "@/lib/api/errors";
import { unwrap } from "@/lib/api/unwrap";
import type { components } from "@/lib/api/schema";
import { localizedFieldMessages } from "@/lib/field-messages";
import { toApiError } from "@/lib/form-errors";
import type { CategoryRef, Item } from "@/lib/items";
import { centsToInput, parsePrice } from "@/lib/money";
import { checkImageFile } from "@/lib/item-image";
import { ItemImage } from "@/components/items/item-image";

type ItemUpdate = components["schemas"]["ItemUpdate"];
type Fields = Partial<Record<"name" | "price" | "category" | "description", string>>;

type Props = {
  slug: string;
  categories: CategoryRef[];
  /** Sem `item`: cria. Com `item`: edita (e permite excluir). */
  item?: Item;
  /** Categoria pré-selecionada ao criar (vem de `?categoria=`). */
  defaultCategoryId?: string;
};

/** Campo da API -> campo do formulário (o preço é digitado em reais, mas a API recebe `price_cents`). */
const FIELD_OF_API: Record<string, keyof Fields> = {
  name: "name",
  description: "description",
  price_cents: "price",
  category_id: "category",
};

export function ItemForm({ slug, categories, item, defaultCategoryId }: Props) {
  const router = useRouter();
  const [current, setCurrent] = useState(item); // última versão salva (para saber o que mudou)
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [price, setPrice] = useState(item ? centsToInput(item.price_cents) : "");
  const [categoryId, setCategoryId] = useState(item?.category_id ?? defaultCategoryId ?? "");

  const [fieldErrors, setFieldErrors] = useState<Fields>({});
  const [error, setError] = useState<ApiError | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(item?.image_url ?? null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const listUrl = `/painel/${slug}/itens`;
  const busy = pending || deleting;

  function applyServerError(caught: unknown) {
    const err = toApiError(caught);
    if (err.is("unauthenticated")) router.replace("/login?expired=1");
    if (err.is("item_name_taken")) setFieldErrors({ name: err.message });
    else if (err.is("category_not_found")) setFieldErrors({ category: err.message });
    else if (err.is("validation_error")) {
      const mapped: Fields = {};
      for (const [apiField, message] of Object.entries(localizedFieldMessages(err))) {
        const field = FIELD_OF_API[apiField];
        if (field) mapped[field] = message;
      }
      if (Object.keys(mapped).length > 0) setFieldErrors(mapped);
      else setError(err);
    } else setError(err);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const cleanName = name.trim();
    const cleanDescription = description.trim() || null;
    const parsed = parsePrice(price);
    const problems: Fields = {};
    if (!cleanName) problems.name = "Informe o nome";
    if (!parsed.ok) problems.price = parsed.message;
    if (!categoryId) problems.category = "Escolha a categoria";
    setSaved(null);
    setError(null);
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0 || !parsed.ok) return; // nada vai para a API com dado inválido

    setPending(true);
    try {
      if (!current) {
        const created = await unwrap(
          api.POST("/admin/{slug}/items", {
            params: { path: { slug } },
            body: {
              category_id: categoryId,
              name: cleanName,
              description: cleanDescription,
              price_cents: parsed.cents,
            },
          }),
        );
        router.push(`${listUrl}/${created.id}`); // segue para a edição: é lá que se cadastram as opções
        router.refresh();
        return; // continua "enviando" até a navegação terminar
      }

      const changes: ItemUpdate = {};
      if (cleanName !== current.name) changes.name = cleanName;
      if (cleanDescription !== current.description) changes.description = cleanDescription;
      if (parsed.cents !== current.price_cents) changes.price_cents = parsed.cents;
      if (categoryId !== current.category_id) changes.category_id = categoryId;
      if (Object.keys(changes).length === 0) {
        setSaved("Nenhuma alteração para salvar.");
      } else {
        const updated = await unwrap(
          api.PATCH("/admin/{slug}/items/{item_id}", {
            params: { path: { slug, item_id: current.id } },
            body: changes,
          }),
        );
        setCurrent(updated);
        setName(updated.name);
        setDescription(updated.description ?? "");
        setPrice(centsToInput(updated.price_cents));
        setCategoryId(updated.category_id);
        setSaved("Alterações salvas.");
      }
    } catch (caught) {
      applyServerError(caught);
    }
    setPending(false);
  }

  async function onDelete() {
    if (!current || busy) return;
    setDeleting(true);
    setError(null);
    try {
      await unwrap(api.DELETE("/admin/{slug}/items/{item_id}", { params: { path: { slug, item_id: current.id } } }));
    } catch (caught) {
      const err = toApiError(caught);
      if (!err.is("item_not_found")) {
        // já não existe = o objetivo foi atingido; qualquer outro erro, mostra
        applyServerError(caught);
        setConfirmingDelete(false);
        setDeleting(false);
        return;
      }
    }
    router.push(listUrl);
    router.refresh();
  }

  /** Envio direto ao armazenamento em duas etapas: pede a URL, envia o arquivo e confirma na API. */
  async function onImageChosen(file: File) {
    if (!current || imageBusy) return;
    const problem = checkImageFile(file);
    setImageError(problem);
    if (problem) return;
    setImageBusy(true);
    try {
      const ticket = await unwrap(
        api.POST("/admin/{slug}/items/{item_id}/image/upload-url", {
          params: { path: { slug, item_id: current.id } },
          body: { content_type: file.type as "image/jpeg" | "image/png" | "image/webp", size: file.size },
        }),
      );
      const sent = await fetch(ticket.url, { method: "PUT", headers: ticket.headers, body: file });
      if (!sent.ok) throw new Error("upload");
      const updated = await unwrap(
        api.PUT("/admin/{slug}/items/{item_id}/image", {
          params: { path: { slug, item_id: current.id } },
          body: { key: ticket.key },
        }),
      );
      setCurrent(updated);
      setImageUrl(updated.image_url ?? null);
      setSaved("Imagem atualizada.");
    } catch (caught) {
      if (caught instanceof Error && caught.message === "upload") {
        setImageError("Não foi possível enviar a imagem. Tente de novo.");
      } else {
        const err = toApiError(caught);
        if (err.is("unauthenticated")) router.replace("/login?expired=1");
        setImageError(err.message);
      }
    } finally {
      setImageBusy(false);
    }
  }

  async function onImageRemoved() {
    if (!current || imageBusy) return;
    setImageBusy(true);
    setImageError(null);
    try {
      await unwrap(
        api.DELETE("/admin/{slug}/items/{item_id}/image", { params: { path: { slug, item_id: current.id } } }),
      );
      setImageUrl(null);
      setSaved("Imagem removida.");
    } catch (caught) {
      setImageError(toApiError(caught).message);
    } finally {
      setImageBusy(false);
    }
  }

  return (
    <div className="grid gap-6">
      {current ? (
        <ItemImage
          url={imageUrl}
          name={current.name}
          busy={imageBusy}
          error={imageError}
          onChoose={onImageChosen}
          onRemove={onImageRemoved}
        />
      ) : null}
      <form onSubmit={onSubmit} className="grid gap-5" noValidate>
        {error ? <FormAlert title="Não foi possível salvar" error={error} /> : null}
        {saved ? (
          <Alert role="status">
            <AlertDescription>{saved}</AlertDescription>
          </Alert>
        ) : null}

        <FormSelect
          id="category_id"
          label="Categoria"
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
          error={fieldErrors.category}
          disabled={busy}
        >
          {categoryId ? null : (
            <option value="" disabled>
              Escolha a categoria
            </option>
          )}
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </FormSelect>
        <FormField
          id="name"
          label="Nome"
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          error={fieldErrors.name}
          disabled={busy}
          required
        />
        <FormField
          id="price"
          label="Preço (R$)"
          inputMode="decimal"
          placeholder="0,00"
          value={price}
          onChange={(event) => setPrice(event.target.value)}
          hint="Em reais, com vírgula: 12,50"
          error={fieldErrors.price}
          disabled={busy}
          required
        />
        <FormTextarea
          id="description"
          label="Descrição (opcional)"
          value={description}
          maxLength={500}
          rows={3}
          onChange={(event) => setDescription(event.target.value)}
          error={fieldErrors.description}
          disabled={busy}
        />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy}>
            {pending ? "Salvando…" : current ? "Salvar alterações" : "Criar item"}
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => router.push(listUrl)}>
            {current ? "Voltar" : "Cancelar"}
          </Button>
        </div>
      </form>

      {current ? (
        <section className="grid gap-3 border-t pt-6" aria-label="Excluir item">
          {confirmingDelete ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto text-sm">Excluir “{current.name}” e as opções dele?</span>
              <Button variant="destructive" size="sm" disabled={busy} onClick={() => void onDelete()}>
                {deleting ? "Excluindo…" : "Confirmar exclusão"}
              </Button>
              <Button variant="outline" size="sm" disabled={deleting} onClick={() => setConfirmingDelete(false)}>
                Cancelar
              </Button>
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="self-start"
              disabled={busy}
              onClick={() => setConfirmingDelete(true)}
            >
              <Trash2 aria-hidden />
              Excluir item
            </Button>
          )}
        </section>
      ) : null}
    </div>
  );
}
