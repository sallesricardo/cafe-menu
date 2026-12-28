import { describe, expect, it } from "vitest";

import { checkImageFile, MAX_IMAGE_BYTES } from "./item-image";

describe("checkImageFile", () => {
  it.each([
    ["image/jpeg", 1000],
    ["image/png", 1000],
    ["image/webp", MAX_IMAGE_BYTES],
  ])("aceita %s de %i bytes", (type, size) => {
    expect(checkImageFile({ type, size })).toBeNull();
  });

  it.each([
    ["image/gif", 1000, "Use uma imagem JPEG, PNG ou WebP"],
    ["image/svg+xml", 1000, "Use uma imagem JPEG, PNG ou WebP"],
    ["text/html", 1000, "Use uma imagem JPEG, PNG ou WebP"],
    ["", 1000, "Use uma imagem JPEG, PNG ou WebP"],
    ["image/png", 0, "O arquivo está vazio"],
    ["image/png", MAX_IMAGE_BYTES + 1, "A imagem passa de 2 MB; escolha uma menor"],
  ])("recusa %s com %i bytes", (type, size, message) => {
    expect(checkImageFile({ type, size })).toBe(message);
  });
});
