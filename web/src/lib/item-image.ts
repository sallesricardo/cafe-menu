/** Mesmos tipos e teto de tamanho que a API aceita (api/app/config.py: max_image_bytes = 2 MB). */
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export type ImageProblem = string | null;

/** Confere o arquivo escolhido antes de pedir a URL de envio (a API confere de novo, de verdade). */
export function checkImageFile(file: { type: string; size: number }): ImageProblem {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return "Use uma imagem JPEG, PNG ou WebP";
  if (file.size <= 0) return "O arquivo está vazio";
  if (file.size > MAX_IMAGE_BYTES) return "A imagem passa de 2 MB; escolha uma menor";
  return null;
}

/**
 * Passo 2 do envio direto ao armazenamento: o navegador faz PUT do arquivo na URL assinada.
 * Lança `Error("upload")` quando o armazenamento recusa (tipo, tamanho ou assinatura).
 */
export async function uploadToStorage(url: string, headers: Record<string, string>, file: Blob): Promise<void> {
  const sent = await fetch(url, { method: "PUT", headers, body: file });
  if (!sent.ok) throw new Error("upload");
}
