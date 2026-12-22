// Funções puras do formulário de inspeção.
import { rotuloItem } from "./inspecao.ts";
import {
  CAMPOS_EXTINTOR, ITENS_CHECKLIST,
  type CampoData, type CamposExtintor, type Checklist, type Datas, type ItemChecklist, type TipoExtintor,
} from "./tipos.ts";
import { DATAS } from "./validar.ts";

/** Respostas obrigatórias que faltam, na ordem da tela. "quem" e "observacao" são os outros campos. */
export function faltas(checklist: Partial<Checklist>, observacao: string, quem: string) {
  const itens = Object.keys(ITENS_CHECKLIST) as ItemChecklist[];
  const falta: (ItemChecklist | "observacao" | "quem")[] = itens.filter((i) => !checklist[i]);
  if (!observacao.trim() && itens.some((i) => checklist[i] === "problema")) falta.push("observacao");
  if (!quem) falta.push("quem");
  return falta;
}

/** Aviso depois de salvar. Ponto e vírgula: há item com vírgula no nome. */
export function avisoInspecao(checklist: Partial<Checklist>, tipo: TipoExtintor): string {
  const itens = (Object.keys(ITENS_CHECKLIST) as ItemChecklist[]).filter((i) => checklist[i] === "problema");
  if (itens.length === 0) return "Inspeção registrada: OK.";
  return `Inspeção registrada com ${itens.length} ${itens.length === 1 ? "problema" : "problemas"}: ${itens.map((i) => rotuloItem(i, tipo)).join("; ")}.`;
}

/** Datas estranhas entre as que mudaram. É só um aviso: não impede salvar. */
export function avisosDatas(datas: Datas, mudadas: readonly string[], hoje: string): string[] {
  const limite = `${Number(hoje.slice(0, 4)) + 10}${hoje.slice(4)}`;
  const avisos = DATAS.filter((c) => mudadas.includes(c) && (datas[c] ?? "") > limite)
    .map((c) => `${CAMPOS_EXTINTOR[c]} está mais de 10 anos à frente.`);
  const pares: [CampoData, CampoData][] = [
    ["ultimaRecarga", "proximaRecarga"],
    ["ultimoTesteHidrostatico", "proximoTesteHidrostatico"],
  ];
  for (const [ultima, proxima] of pares) {
    const [u, p] = [datas[ultima], datas[proxima]];
    if (u && p && p < u && (mudadas.includes(ultima) || mudadas.includes(proxima)))
      avisos.push(`${CAMPOS_EXTINTOR[proxima]} é anterior a ${CAMPOS_EXTINTOR[ultima].toLowerCase()}.`);
  }
  return avisos;
}

/**
 * Depois de um conflito: os campos em conflito e os que a pessoa não mexeu passam a mostrar o valor atual.
 * Sem isso, um campo intocado e desatualizado pareceria uma mudança e desfaria a de outra pessoa.
 */
export function recarregarDatas(
  digitadas: Record<CampoData, string>,
  antes: Partial<CamposExtintor>,
  agora: Partial<CamposExtintor>,
  conflito: Partial<CamposExtintor>,
): Record<CampoData, string> {
  return Object.fromEntries(
    DATAS.map((c) => [c, c in conflito || digitadas[c] === (antes[c] ?? "") ? (agora[c] ?? "") : digitadas[c]]),
  ) as Record<CampoData, string>;
}
