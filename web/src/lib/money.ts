/**
 * Dinheiro: a API guarda CENTAVOS em inteiro (nunca número com vírgula). A tela fala em reais, no formato
 * brasileiro. Toda conversão é feita com texto e inteiros, sem `float`, para "0,10" e "1,15" não virarem
 * 0.1 + erro de arredondamento.
 */

/** Mesmo teto da API (api/app/models/core.py: MAX_PRICE_CENTS): R$ 100.000,00. */
export const MAX_PRICE_CENTS = 10_000_000;

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export type PriceParse = { ok: true; cents: number } | { ok: false; message: string };

const PLAIN = /^\d+(,\d{1,2})?$/; //             1234  12,5  12,50
const THOUSANDS = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/; // 1.234  1.234,56  12.345.678,90
const DOT_DECIMAL = /^\d+\.\d{1,2}$/; //          12.5  12.50   (ponto como decimal, 1 ou 2 casas)

const FORMAT_HINT = "Use o formato 12,50";
const TOO_HIGH = `O preço máximo é ${formatCents(MAX_PRICE_CENTS)}`;

/**
 * Converte o que a pessoa digitou em centavos.
 *
 * Aceita "12", "12,5", "12,50", "1.234,56", "R$ 12,50" e, por costume, "12.50". Um ponto seguido de
 * exatamente 3 dígitos é separador de milhar ("1.500" = R$ 1.500,00); com 1 ou 2 dígitos é decimal.
 * Recusa vazio, negativo, letras, mais de 2 casas decimais e valores acima de MAX_PRICE_CENTS.
 */
export function parsePrice(raw: string): PriceParse {
  const text = raw.replace(/^\s*R\$\s*/i, "").replace(/\s+/g, "");
  if (text === "") return { ok: false, message: "Informe o preço" };

  let whole: string;
  let fraction: string;
  if (PLAIN.test(text) || THOUSANDS.test(text)) {
    const [integerPart, decimalPart = ""] = text.split(",");
    whole = integerPart.replaceAll(".", "");
    fraction = decimalPart;
  } else if (DOT_DECIMAL.test(text)) {
    [whole, fraction] = text.split(".");
  } else {
    return { ok: false, message: FORMAT_HINT };
  }

  if (whole.replace(/^0+/, "").length > 9) return { ok: false, message: TOO_HIGH }; // antes de virar número
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (cents > MAX_PRICE_CENTS) return { ok: false, message: TOO_HIGH };
  return { ok: true, cents };
}

/** `1250` -> "R$ 12,50" (para mostrar). */
export function formatCents(cents: number): string {
  return BRL.format(cents / 100);
}

/** `1250` -> "12,50" (para preencher o campo de edição, sem símbolo). Só inteiros, sem float. */
export function centsToInput(cents: number): string {
  return `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, "0")}`;
}
