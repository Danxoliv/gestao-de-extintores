// Funções puras das etiquetas: folhas A4 e desenho do QR.
import QRCode from "qrcode";

/** Grade de 3 x 6 etiquetas de 60 x 40 mm (ver .folha em globals.css). */
export const POR_FOLHA = 18;

export function emFolhas<T>(itens: T[]): T[][] {
  return Array.from({ length: Math.ceil(itens.length / POR_FOLHA) }, (_, i) =>
    itens.slice(i * POR_FOLHA, (i + 1) * POR_FOLHA),
  );
}

const MARGEM = 4; // módulos em branco em volta, exigidos pelo padrão QR

/** Um único caminho SVG com os módulos escuros. lado inclui a margem. */
export function caminhoQr(texto: string): { lado: number; d: string } {
  // H (30% de recuperação): até 10 caracteres cabem no mesmo tamanho 21 x 21.
  const { size, data } = QRCode.create(texto, { errorCorrectionLevel: "H" }).modules;
  let d = "";
  for (let i = 0; i < data.length; i++)
    if (data[i]) d += `M${(i % size) + MARGEM} ${Math.floor(i / size) + MARGEM}h1v1h-1z`;
  return { lado: size + 2 * MARGEM, d };
}
