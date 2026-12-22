"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";

import { FormAlert } from "@/components/form-alert";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";
import type { ApiError } from "@/lib/api/errors";
import { unwrap } from "@/lib/api/unwrap";
import { localizedFieldMessages } from "@/lib/field-messages";
import { toApiError } from "@/lib/form-errors";
import { safeNext } from "@/lib/redirect";

/**
 * Aviso de "sessão expirada" (`/login?expired=1`). Fica à parte, com o próprio <Suspense>, porque
 * `useSearchParams()` só resolve no navegador: se estivesse no formulário, o servidor entregaria o
 * formulário vazio e ele só apareceria depois que o JavaScript carregasse.
 */
function ExpiredNotice({ hidden }: { hidden: boolean }) {
  const expired = useSearchParams().get("expired") === "1";
  if (!expired || hidden) return null;
  return (
    <Alert>
      <AlertDescription>Sua sessão expirou. Entre novamente para continuar.</AlertDescription>
    </Alert>
  );
}

export function LoginForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return; // evita envio duplo
    const form = new FormData(event.currentTarget);
    // O destino é lido só aqui, no envio (evento do navegador): assim o formulário não depende de
    // `useSearchParams()` e já vem pronto no HTML do servidor. safeNext aceita só caminhos internos.
    const next = safeNext(new URLSearchParams(window.location.search).get("next"));
    setPending(true);
    setError(null);
    try {
      await unwrap(
        api.POST("/auth/login", { body: { email: String(form.get("email")), password: String(form.get("password")) } }),
      );
      router.replace(next); // `next` já passou por safeNext: só caminhos internos
      router.refresh();
      // continua "pending" até a navegação terminar, para não deixar enviar de novo
    } catch (caught) {
      setError(toApiError(caught));
      setPending(false);
    }
  }

  const fieldErrors = error?.is("validation_error") ? localizedFieldMessages(error) : {};

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      <Suspense fallback={null}>
        <ExpiredNotice hidden={error !== null} />
      </Suspense>
      {error && !error.is("validation_error") ? (
        <FormAlert title="Não foi possível entrar" error={error} />
      ) : null}
      <FormField
        id="email"
        type="email"
        label="E-mail"
        autoComplete="email"
        required
        error={fieldErrors.email}
        disabled={pending}
      />
      <FormField
        id="password"
        type="password"
        label="Senha"
        autoComplete="current-password"
        required
        error={fieldErrors.password}
        disabled={pending}
      />
      <Button type="submit" disabled={pending}>
        {pending ? "Entrando…" : "Entrar"}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Ainda não tem conta?{" "}
        <Link href="/cadastro" className="text-foreground underline underline-offset-4">
          Criar conta
        </Link>
      </p>
    </form>
  );
}
