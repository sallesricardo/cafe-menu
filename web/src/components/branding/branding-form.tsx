"use client";

import { ImageIcon, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { FormAlert } from "@/components/form-alert";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api/client";
import { ApiError, type ApiError as ApiErrorType } from "@/lib/api/errors";
import { unwrap } from "@/lib/api/unwrap";
import { brandStyle, HEX_COLOR, readableTextOn } from "@/lib/brand";
import { checkImageFile, IMAGE_TYPES, uploadToStorage } from "@/lib/item-image";
import { toApiError } from "@/lib/form-errors";
import type { components } from "@/lib/api/schema";

export type Branding = components["schemas"]["BrandingOut"];
type Kind = "logo" | "cover";

const DEFAULT_COLOR = "#6b4f3a"; // cor inicial do seletor; só vale se a pessoa salvar

type Props = { slug: string; initial: Branding; canManage: boolean };

export function BrandingForm({ slug, initial, canManage }: Props) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [color, setColor] = useState(initial.primary_color ?? DEFAULT_COLOR);
  const [colorError, setColorError] = useState<string | null>(null);
  const [error, setError] = useState<ApiErrorType | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function fail(caught: unknown): ApiErrorType {
    const err = toApiError(caught);
    if (err.is("unauthenticated")) router.replace("/login?expired=1");
    return err;
  }

  async function saveColor(value: string | null) {
    setError(null);
    setNotice(null);
    setColorError(null);
    if (value !== null && !HEX_COLOR.test(value)) {
      setColorError("Use o formato #rrggbb, por exemplo #8b5e3c");
      return;
    }
    setBusy(true);
    try {
      const updated = await unwrap(
        api.PUT("/admin/{slug}/branding", { params: { path: { slug } }, body: { primary_color: value } }),
      );
      setSaved(updated);
      setColor(updated.primary_color ?? DEFAULT_COLOR);
      setNotice(value === null ? "Cor padrão restaurada." : "Cor salva.");
    } catch (caught) {
      setError(fail(caught));
    } finally {
      setBusy(false);
    }
  }

  async function chooseImage(kind: Kind, file: File) {
    setError(null);
    setNotice(null);
    const problem = checkImageFile(file);
    if (problem) return setError(new ApiError({ status: 422, code: "invalid_image", message: problem }));
    setBusy(true);
    try {
      const ticket = await unwrap(
        api.POST("/admin/{slug}/branding/{kind}/upload-url", {
          params: { path: { slug, kind } },
          body: { content_type: file.type as (typeof IMAGE_TYPES)[number], size: file.size },
        }),
      );
      await uploadToStorage(ticket.url, ticket.headers, file);
      const updated = await unwrap(
        api.PUT("/admin/{slug}/branding/{kind}", { params: { path: { slug, kind } }, body: { key: ticket.key } }),
      );
      setSaved(updated);
      setNotice(kind === "logo" ? "Logo atualizada." : "Capa atualizada.");
    } catch (caught) {
      if (caught instanceof Error && caught.message === "upload") {
        setError(
          new ApiError({
            status: 0,
            code: "upload_failed",
            message: "Não foi possível enviar a imagem. Tente de novo.",
          }),
        );
      } else {
        setError(fail(caught));
      }
    } finally {
      setBusy(false);
    }
  }

  async function removeImage(kind: Kind) {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await unwrap(api.DELETE("/admin/{slug}/branding/{kind}", { params: { path: { slug, kind } } }));
      setSaved((current) => ({ ...current, [kind === "logo" ? "logo_url" : "cover_url"]: null }));
      setNotice(kind === "logo" ? "Logo removida." : "Capa removida.");
    } catch (caught) {
      setError(fail(caught));
    } finally {
      setBusy(false);
    }
  }

  const style = brandStyle(color);
  const preview = HEX_COLOR.test(color);

  return (
    <div className="grid gap-8">
      {!canManage ? (
        <Alert role="status">
          <AlertDescription>
            Você tem acesso somente leitura. Donos e administradores alteram a aparência.
          </AlertDescription>
        </Alert>
      ) : null}
      {error ? <FormAlert title="Não foi possível salvar" error={error} /> : null}
      {notice ? (
        <Alert role="status">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      <section aria-labelledby="cor-titulo" className="grid gap-3">
        <h2 id="cor-titulo" className="font-medium">
          Cor principal
        </h2>
        <p className="text-sm text-muted-foreground">Usada nas categorias e nos destaques do cardápio público.</p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="grid gap-2">
            <Label htmlFor="cor-seletor">Escolher</Label>
            <input
              id="cor-seletor"
              type="color"
              value={preview ? color : DEFAULT_COLOR}
              disabled={!canManage || busy}
              onChange={(event) => setColor(event.target.value)}
              className="h-9 w-14 cursor-pointer rounded-md border bg-transparent p-1 disabled:cursor-not-allowed"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="cor-texto">Código</Label>
            <Input
              id="cor-texto"
              value={color}
              maxLength={7}
              className="w-32 font-mono"
              aria-invalid={colorError ? true : undefined}
              aria-describedby={colorError ? "cor-erro" : undefined}
              disabled={!canManage || busy}
              onChange={(event) => setColor(event.target.value.toLowerCase())}
            />
          </div>
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={busy || !preview} onClick={() => void saveColor(color)}>
                Salvar cor
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || saved.primary_color === null}
                onClick={() => void saveColor(null)}
              >
                Usar cor padrão
              </Button>
            </div>
          ) : null}
        </div>
        {colorError ? (
          <p id="cor-erro" role="alert" className="text-sm text-destructive">
            {colorError}
          </p>
        ) : null}
        <div style={style} aria-label="Prévia da cor" className="flex h-16 items-center gap-3 rounded-lg border px-4">
          <span
            className="rounded-full px-4 py-1.5 text-sm"
            style={{ background: preview ? color : undefined, color: preview ? readableTextOn(color) : undefined }}
          >
            Cafés
          </span>
          <span className="text-sm text-muted-foreground">Prévia: a categoria no cardápio público</span>
        </div>
      </section>

      <BrandImage
        kind="logo"
        title="Logo"
        hint="Quadrada, de preferência. Aparece ao lado do nome."
        url={saved.logo_url}
        canManage={canManage}
        busy={busy}
        onChoose={(file) => void chooseImage("logo", file)}
        onRemove={() => void removeImage("logo")}
      />
      <BrandImage
        kind="cover"
        title="Capa"
        hint="Na horizontal, no topo do cardápio."
        url={saved.cover_url}
        canManage={canManage}
        busy={busy}
        onChoose={(file) => void chooseImage("cover", file)}
        onRemove={() => void removeImage("cover")}
      />
    </div>
  );
}

function BrandImage({
  kind,
  title,
  hint,
  url,
  canManage,
  busy,
  onChoose,
  onRemove,
}: {
  kind: Kind;
  title: string;
  hint: string;
  url: string | null;
  canManage: boolean;
  busy: boolean;
  onChoose: (file: File) => void;
  onRemove: () => void;
}) {
  const id = `${kind}-arquivo`;
  return (
    <section aria-labelledby={`${kind}-titulo`} className="grid gap-3">
      <h2 id={`${kind}-titulo`} className="font-medium">
        {title}
      </h2>
      <p className="text-sm text-muted-foreground">{hint} JPEG, PNG ou WebP, até 2 MB.</p>
      <div className="flex flex-wrap items-center gap-4">
        <div
          className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted ${
            kind === "logo" ? "size-24" : "h-24 w-56"
          }`}
        >
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element -- imagem do armazenamento, sem otimizador
            <img src={url} alt={`${title} atual`} className="size-full object-cover" />
          ) : (
            <ImageIcon className="size-8 text-muted-foreground" aria-hidden />
          )}
        </div>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => document.getElementById(id)?.click()}
            >
              {busy ? "Enviando…" : url ? "Trocar" : "Enviar"}
            </Button>
            {url ? (
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onRemove}>
                <Trash2 aria-hidden />
                Remover
              </Button>
            ) : null}
            <input
              id={id}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) onChoose(file);
              }}
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}
