"use client";

import { ImageIcon, Trash2 } from "lucide-react";
import { useRef } from "react";

import { Button } from "@/components/ui/button";

type Props = {
  url: string | null;
  name: string;
  busy: boolean;
  error: string | null;
  onChoose: (file: File) => void;
  onRemove: () => void;
};

/** Foto do item: mostra a imagem atual e permite trocar ou remover. A validação é feita na escolha. */
export function ItemImage({ url, name, busy, error, onChoose, onRemove }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <section aria-label="Foto do item" className="flex flex-wrap items-center gap-4">
      <div className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- URL do armazenamento, não passa pelo otimizador
          <img src={url} alt={`Foto de ${name}`} className="size-full object-cover" />
        ) : (
          <ImageIcon className="size-8 text-muted-foreground" aria-hidden />
        )}
      </div>
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "Enviando…" : url ? "Trocar foto" : "Adicionar foto"}
          </Button>
          {url ? (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onRemove}>
              <Trash2 aria-hidden />
              Remover foto
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">JPEG, PNG ou WebP, até 2 MB.</p>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = ""; // permite escolher o mesmo arquivo de novo
            if (file) onChoose(file);
          }}
        />
      </div>
    </section>
  );
}
