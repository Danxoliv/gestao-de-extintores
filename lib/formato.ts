// Funções puras das telas: formatação, busca, formulário e mensagens de erro.
import { normalizarCodigo } from "./codigo.ts";
import {
  CAMPOS_EXTINTOR, SITUACOES, TIPOS_EXTINTOR,
  type CampoExtintor, type CamposExtintor, type Local, type Valor,
} from "./tipos.ts";

/** 'YYYY-MM-DD' vira 'dd/mm/aaaa'. Sem Date, para o fuso não mudar o dia. */
export function formatarData(data: string | null | undefined): string {
  if (!data) return "sem data";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : data;
}

/** Nome com unidade e setor, para distinguir locais de mesmo nome. */
export function nomeDoLocal(l: Pick<Local, "nome" | "unidade" | "setor">): string {
  return [l.nome, l.unidade, l.setor].filter(Boolean).join(" · ");
}

/** Aceita "4,5" e "4.5". Vazio vira null; o que não for número vira NaN, recusado por validarCampo. */
export function lerNumero(texto: string): number | null {
  const t = texto.trim();
  if (!t) return null;
  return /^\d+([.,]\d+)?$/.test(t) ? Number(t.replace(",", ".")) : NaN;
}

const semAcento = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** A busca aparece em algum dos textos, sem diferenciar acentos e maiúsculas. */
export function combina(busca: string, textos: (string | null | undefined)[]): boolean {
  const b = semAcento(busca.trim());
  if (!b) return true;
  const codigo = normalizarCodigo(busca);
  return textos.some((t) => !!t && (semAcento(t).includes(b) || t === codigo));
}

/** Valor de um campo como aparece na ficha e no histórico. */
export function mostrarValor(campo: CampoExtintor, v: Valor | undefined, locais: ReadonlyMap<string, string>): string {
  if (v === null || v === undefined || v === "") return "Não informado";
  const t = String(v);
  if (campo === "localId") return locais.get(t) ?? "Local excluído";
  if (campo === "tipo") return TIPOS_EXTINTOR[t as keyof typeof TIPOS_EXTINTOR] ?? t;
  if (campo === "situacao") return SITUACOES[t as keyof typeof SITUACOES] ?? t;
  if (campo === "carga") return t.replace(".", ",");
  return formatarData(t);
}

export type Formulario = Record<CampoExtintor, string>;

export function paraFormulario(e: Partial<CamposExtintor>): Formulario {
  const f = Object.fromEntries(
    (Object.keys(CAMPOS_EXTINTOR) as CampoExtintor[]).map((c) => [c, String(e[c] ?? "")]),
  ) as Formulario;
  f.carga = f.carga.replace(".", ",");
  f.situacao ||= "ativo";
  return f;
}

export function doFormulario(f: Formulario): CamposExtintor {
  return {
    ...(Object.fromEntries(Object.entries(f).map(([c, v]) => [c, v.trim() || null])) as unknown as CamposExtintor),
    carga: lerNumero(f.carga),
    anoFabricacao: lerNumero(f.anoFabricacao),
  };
}

/** O que está errado em um campo, pelas regras dele no HTML. Vazio se está certo. */
export function erroNativo({ type, validity: v }: { type: string; validity: Partial<ValidityState> }): string {
  if (v.valid) return "";
  // Data digitada pela metade: chega vazia, então vem antes de "falta preencher".
  if (v.badInput) return "Data incompleta.";
  if (v.valueMissing)
    return type === "date" ? "Informe a data." : type.startsWith("text") ? "Preencha este campo." : "Escolha uma opção.";
  // O único limite nas telas é o da data do serviço.
  if (v.rangeOverflow) return "A data não pode ser futura.";
  return "Valor inválido.";
}

export const SEM_INTERNET = "Sem conexão. É preciso internet para salvar. Seus dados continuam na tela.";

export function mensagemErro(e: unknown): string {
  const { name, code, message } = (e ?? {}) as { name?: string; code?: string; message?: string };
  if (name === "ErroDados" && message) return message;
  // As regras recusam sem dizer o motivo: o texto não pode afirmar qual foi.
  if (code === "permission-denied")
    return "O banco de dados recusou. Pode ser falta de permissão ou algum dado inválido. Confira os dados e tente de novo. Se continuar, peça ajuda ao administrador.";
  if (code === "unauthenticated") return "Seu acesso expirou. Saia do app e entre de novo.";
  if (code === "resource-exhausted") return "O limite de uso do banco de dados foi atingido. Tente de novo mais tarde.";
  if (code === "aborted" || code === "failed-precondition")
    return "Não foi possível concluir. Pode haver outra pessoa salvando ao mesmo tempo. Tente de novo.";
  if (code === "unavailable" || code === "deadline-exceeded") return SEM_INTERNET;
  return "Não foi possível concluir. Confira a internet e tente de novo.";
}
