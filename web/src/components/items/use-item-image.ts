import { useState } from "react";

import { api } from "@/lib/api/client";
import { toApiError } from "@/lib/form-errors";
import { unwrap } from "@/lib/api/unwrap";
import type { Item } from "@/lib/items";
import { checkImageFile } from "@/lib/item-image";

type Options = {
  slug: string;
  /** null enquanto o item ainda não foi salvo (criação): nada é enviado. */
  itemId: string | null;
  initialUrl: string | null;
  /** Chamado quando a API devolve o item atualizado (depois de trocar a foto). */
  onUpdated: (item: Item) => void;
  /** Mensagem de sucesso para mostrar no formulário. */
  onMessage: (message: string) => void;
  /** Sessão expirada: o chamador decide para onde levar a pessoa. */
  onUnauthenticated: () => void;
};

/**
 * Foto de um item: envio direto ao armazenamento em duas etapas (pedir a URL, enviar o arquivo,
 * confirmar na API) e remoção. O estado da foto fica aqui; o item salvo continua com o formulário.
 */
export function useItemImage({ slug, itemId, initialUrl, onUpdated, onMessage, onUnauthenticated }: Options) {
  const [imageUrl, setImageUrl] = useState<string | null>(initialUrl);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);

  async function choose(file: File) {
    if (!itemId || imageBusy) return;
    const problem = checkImageFile(file);
    setImageError(problem);
    if (problem) return;
    setImageBusy(true);
    try {
      const ticket = await unwrap(
        api.POST("/admin/{slug}/items/{item_id}/image/upload-url", {
          params: { path: { slug, item_id: itemId } },
          body: { content_type: file.type as "image/jpeg" | "image/png" | "image/webp", size: file.size },
        }),
      );
      const sent = await fetch(ticket.url, { method: "PUT", headers: ticket.headers, body: file });
      if (!sent.ok) throw new Error("upload");
      const updated = await unwrap(
        api.PUT("/admin/{slug}/items/{item_id}/image", {
          params: { path: { slug, item_id: itemId } },
          body: { key: ticket.key },
        }),
      );
      onUpdated(updated);
      setImageUrl(updated.image_url ?? null);
      onMessage("Imagem atualizada.");
    } catch (caught) {
      if (caught instanceof Error && caught.message === "upload") {
        setImageError("Não foi possível enviar a imagem. Tente de novo.");
      } else {
        const err = toApiError(caught);
        if (err.is("unauthenticated")) onUnauthenticated();
        setImageError(err.message);
      }
    } finally {
      setImageBusy(false);
    }
  }

  async function remove() {
    if (!itemId || imageBusy) return;
    setImageBusy(true);
    setImageError(null);
    try {
      await unwrap(api.DELETE("/admin/{slug}/items/{item_id}/image", { params: { path: { slug, item_id: itemId } } }));
      setImageUrl(null);
      onMessage("Imagem removida.");
    } catch (caught) {
      setImageError(toApiError(caught).message);
    } finally {
      setImageBusy(false);
    }
  }

  return { imageUrl, imageError, imageBusy, choose, remove };
}
