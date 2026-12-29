import type { CSSProperties } from "react";

/** Cor da marca no formato da API: #rrggbb em minúsculas. */
export const HEX_COLOR = /^#[0-9a-f]{6}$/;

export type Rgb = { r: number; g: number; b: number };

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** Luminância relativa (WCAG 2.x): 0 para preto, 1 para branco. */
export function relativeLuminance(hex: string): number {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Razão de contraste WCAG entre duas cores (de 1 a 21). */
export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Preto ou branco, o que tiver mais contraste sobre a cor da marca. Texto sempre legível. */
export function readableTextOn(background: string): "#000000" | "#ffffff" {
  return contrastRatio(background, "#000000") >= contrastRatio(background, "#ffffff") ? "#000000" : "#ffffff";
}

/**
 * Variáveis CSS da marca para um elemento. Sem cor definida devolve undefined, e o cardápio usa o
 * visual padrão. As classes usam `var(--brand)` e `var(--brand-foreground)`.
 */
export function brandStyle(primaryColor: string | null | undefined): CSSProperties | undefined {
  if (!primaryColor || !HEX_COLOR.test(primaryColor)) return undefined;
  return {
    "--brand": primaryColor,
    "--brand-foreground": readableTextOn(primaryColor),
  } as CSSProperties;
}
