import { CAMPOS_EXTINTOR, SITUACOES, TIPOS_EXTINTOR, type CampoData, type CamposExtintor, type Valor } from "./tipos.ts";

export type MotivoErro = "invalido" | "ja_existe" | "nao_encontrado" | "conflito" | "em_uso" | "tem_registros";

/** Erro esperado da camada de dados. `message` pode ser mostrada na tela. */
export class ErroDados extends Error {
  motivo: MotivoErro;
  /** Só em "conflito": valores que estão gravados agora nos campos conferidos. */
  atuais?: Partial<CamposExtintor>;
  constructor(motivo: MotivoErro, mensagem: string, atuais?: Partial<CamposExtintor>) {
    super(mensagem);
    this.name = "ErroDados";
    this.motivo = motivo;
    this.atuais = atuais;
  }
}

/** Aceita só 'YYYY-MM-DD' que exista no calendário. As regras conferem apenas o formato. */
export function dataValida(texto: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const [a, m, d] = texto.split("-").map(Number);
  const data = new Date(Date.UTC(a, m - 1, d));
  return data.getUTCFullYear() === a && data.getUTCMonth() === m - 1 && data.getUTCDate() === d;
}

/** Remove espaços das pontas; undefined e texto vazio viram null. */
export function limpar(v: Valor | undefined): Valor {
  return (typeof v === "string" ? v.trim() || null : v) ?? null;
}

/** Limites de texto, os mesmos de firestore.rules e do maxLength das telas. */
export const MAX_TEXTO = 2000;
export const MAX_NOME = 200;

export const DATAS: readonly CampoData[] = ["ultimaRecarga", "proximaRecarga", "ultimoTesteHidrostatico", "proximoTesteHidrostatico"];

/** Confere um valor já limpo antes de gravar em `campo`. */
export function validarCampo(campo: string, valor: Valor): void {
  if (!Object.hasOwn(CAMPOS_EXTINTOR, campo)) throw new ErroDados("invalido", `Campo não editável: ${campo}`);
  const texto = String(valor);
  const ok =
    campo === "localId" ? typeof valor === "string"
    : campo === "tipo" ? Object.hasOwn(TIPOS_EXTINTOR, texto)
    : campo === "situacao" ? Object.hasOwn(SITUACOES, texto)
    : valor === null ? true
    : (DATAS as readonly string[]).includes(campo) ? dataValida(texto)
    : campo === "anoFabricacao" ? Number.isInteger(valor) && Number(valor) > 0
    : campo === "carga" ? Number.isFinite(valor) && Number(valor) > 0
    : typeof valor === "string" && valor.length <= MAX_TEXTO;
  if (!ok) throw new ErroDados("invalido", `Valor inválido em ${CAMPOS_EXTINTOR[campo as keyof CamposExtintor]}.`);
}
