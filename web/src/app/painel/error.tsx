"use client";

import { Button } from "@/components/ui/button";

// Falha ao falar com a API dentro do painel (ex.: API fora do ar): mostra o erro e permite tentar de novo.
export default function PanelError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-xl font-semibold">Não foi possível carregar o painel</h1>
      <p className="text-sm text-muted-foreground">
        O servidor não respondeu como esperado. Tente de novo em instantes.
        {error.digest ? ` (código: ${error.digest})` : null}
      </p>
      <Button onClick={reset} className="self-start">
        Tentar de novo
      </Button>
    </main>
  );
}
