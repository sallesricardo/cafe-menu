"use client";

import Link from "next/link";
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

/** Códigos da API que pertencem a um campo específico do formulário. */
const FIELD_OF_CODE: Record<string, string> = {
  email_taken: "email",
  slug_taken: "cafe_slug",
  slug_reserved: "cafe_slug",
};

export function RegisterForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const email = text("email");
    const password = String(form.get("password") ?? "");

    setPending(true);
    setError(null);
    try {
      await unwrap(
        api.POST("/auth/register", {
          body: {
            email,
            password,
            full_name: text("full_name") || null,
            cafe_name: text("cafe_name") || null,
            cafe_slug: text("cafe_slug") || null,
          },
        }),
      );
    } catch (caught) {
      setError(toApiError(caught));
      setPending(false);
      return;
    }

    // Conta criada: entra direto. Se o login falhar, a conta existe e o usuário entra pela tela de login.
    try {
      await unwrap(api.POST("/auth/login", { body: { email, password } }));
      router.replace("/painel");
      router.refresh();
    } catch {
      router.replace("/login");
    }
  }

  const byField = error?.is("validation_error") ? localizedFieldMessages(error) : {};
  if (error && FIELD_OF_CODE[error.code]) byField[FIELD_OF_CODE[error.code]] = error.message;
  const generalError = error && !error.is("validation_error") && !FIELD_OF_CODE[error.code] ? error : null;

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      {generalError ? <FormAlert title="Não foi possível criar a conta" error={generalError} /> : null}
      <FormField
        id="full_name"
        label="Seu nome (opcional)"
        autoComplete="name"
        error={byField.full_name}
        disabled={pending}
      />
      <FormField
        id="email"
        type="email"
        label="E-mail"
        autoComplete="email"
        required
        error={byField.email}
        disabled={pending}
      />
      <FormField
        id="password"
        type="password"
        label="Senha"
        autoComplete="new-password"
        required
        minLength={8}
        hint="Mínimo de 8 caracteres."
        error={byField.password}
        disabled={pending}
      />
      <FormField
        id="cafe_name"
        label="Nome da cafeteria (opcional)"
        hint="Você também pode criar a cafeteria depois, dentro do painel."
        error={byField.cafe_name}
        disabled={pending}
      />
      <FormField
        id="cafe_slug"
        label="Endereço do cardápio (opcional)"
        hint="Se ficar em branco, geramos a partir do nome. Ex.: cafe-central"
        error={byField.cafe_slug}
        disabled={pending}
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Criando…" : "Criar conta"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Já tem conta?{" "}
        <Link href="/login" className="text-foreground underline underline-offset-4">
          Entrar
        </Link>
      </p>
    </form>
  );
}
