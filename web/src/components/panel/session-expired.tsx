"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { buttonVariants } from "@/components/ui/button";

const LOGIN_EXPIRED = "/login?expired=1";

/**
 * Mostrado quando o cookie de login existe mas a API não o aceita mais (token vencido, usuário desativado).
 * Redireciona pelo cliente em vez de chamar `redirect()` no servidor: um `redirect()` lançado durante a
 * renderização do painel faz a validação "instant" do modo dev acusar erro, e assim a pessoa também fica
 * sabendo por que voltou ao login.
 */
export function SessionExpired() {
  const router = useRouter();
  useEffect(() => {
    router.replace(LOGIN_EXPIRED);
  }, [router]);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-xl font-semibold">Sua sessão expirou</h1>
      <p className="text-sm text-muted-foreground">Estamos levando você para a tela de login.</p>
      <Link href={LOGIN_EXPIRED} className={buttonVariants({ className: "self-start" })}>
        Entrar novamente
      </Link>
    </main>
  );
}
