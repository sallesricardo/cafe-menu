"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { FormAlert } from "@/components/form-alert";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";
import type { ApiError } from "@/lib/api/errors";
import { unwrap } from "@/lib/api/unwrap";
import { localizedFieldMessages } from "@/lib/field-messages";
import { toApiError } from "@/lib/form-errors";

const FIELD_OF_CODE: Record<string, string> = { slug_taken: "slug", slug_reserved: "slug" };

export function CreateCafeForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const slug = String(form.get("slug") ?? "").trim();
    setPending(true);
    setError(null);
    try {
      const created = await unwrap(
        api.POST("/tenants", { body: { name: String(form.get("name") ?? "").trim(), slug: slug || null } }),
      );
      router.push(`/painel/${created.slug}`);
      router.refresh();
    } catch (caught) {
      setError(toApiError(caught));
      setPending(false);
    }
  }

  const byField = error?.is("validation_error") ? localizedFieldMessages(error) : {};
  if (error && FIELD_OF_CODE[error.code]) byField[FIELD_OF_CODE[error.code]] = error.message;
  const generalError = error && !error.is("validation_error") && !FIELD_OF_CODE[error.code] ? error : null;

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      {generalError ? <FormAlert title="Não foi possível criar a cafeteria" error={generalError} /> : null}
      <FormField id="name" label="Nome da cafeteria" required error={byField.name} disabled={pending} />
      <FormField
        id="slug"
        label="Endereço do cardápio (opcional)"
        hint="Se ficar em branco, geramos a partir do nome."
        error={byField.slug}
        disabled={pending}
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Criando…" : "Criar cafeteria"}
      </Button>
    </form>
  );
}
