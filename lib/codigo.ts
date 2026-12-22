import { ErroDados } from "./validar.ts";

/** "41", "041", "ext-041" e "EXT041" viram "EXT-041". Devolve null se for inválido, zero ou tiver mais de 6 dígitos. */
export function normalizarCodigo(texto: string): string | null {
  const m = /^(?:EXT\s*-?\s*)?0*([1-9]\d{0,5})$/i.exec(texto.trim());
  return m && `EXT-${m[1].padStart(3, "0")}`;
}

/** Maior número + 1. Códigos inválidos são ignorados. Depois de 999999, lança ErroDados. */
export function proximoCodigo(codigos: string[]): string {
  const maior = codigos.reduce((n, c) => Math.max(n, Number(normalizarCodigo(c)?.slice(4) ?? 0)), 0);
  if (maior >= 999999)
    throw new ErroDados("invalido", "Não há próximo código: a numeração chegou a EXT-999999. Informe um número livre em Novo extintor.");
  return `EXT-${String(maior + 1).padStart(3, "0")}`;
}
