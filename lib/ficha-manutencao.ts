// Funções puras do formulário de manutenção.
import { avisosDatas } from "./ficha-inspecao.ts";
import { formatarData } from "./formato.ts";
import { CAMPOS_EXTINTOR, type CamposExtintor, type Datas, type TipoManutencao } from "./tipos.ts";
import { DATAS } from "./validar.ts";

export type FichaManutencao = {
  tipo: Exclude<TipoManutencao, "substituicao"> | "";
  dataServico: string;
  proximaData: string;
  /** Só no teste hidrostático. */
  recarregado: boolean;
  proximaRecarga: string;
};

export type CampoManutencao = "tipo" | "dataServico" | "proximaData" | "proximaRecarga" | "quem";

/** O que falta ou está errado, na ordem da tela. Data digitada pela metade chega vazia, então cai aqui. */
export function faltasManutencao(f: FichaManutencao, quem: string, hoje: string): Partial<Record<CampoManutencao, string>> {
  const falta: Partial<Record<CampoManutencao, string>> = {};
  if (!f.tipo) falta.tipo = "Escolha o tipo de serviço.";
  if (!f.dataServico) falta.dataServico = "Informe a data completa do serviço.";
  else if (f.dataServico > hoje) falta.dataServico = "A data do serviço não pode ser futura.";
  const proxima = (c: "proximaData" | "proximaRecarga") => {
    if (!f[c]) falta[c] = "Informe a data completa que está na etiqueta.";
    else if (f[c] <= f.dataServico) falta[c] = "A próxima data deve ser depois da data do serviço.";
  };
  if (f.tipo === "nivel2_recarga" || f.tipo === "nivel3_teste_hidrostatico") proxima("proximaData");
  if (f.tipo === "nivel3_teste_hidrostatico" && f.recarregado) proxima("proximaRecarga");
  if (!quem) falta.quem = "Escolha o nome.";
  return falta;
}

/** Datas da ficha que o registro vai gravar, como em registrarManutencao. Serve para mostrar antes de salvar. */
export function datasDaManutencao(f: FichaManutencao): Datas {
  const teste = f.tipo === "nivel3_teste_hidrostatico";
  const recarga = teste ? (f.recarregado ? f.proximaRecarga : "") : f.tipo === "nivel2_recarga" ? f.proximaData : "";
  return {
    ...(recarga && { ultimaRecarga: f.dataServico, proximaRecarga: recarga }),
    ...(teste && { ultimoTesteHidrostatico: f.dataServico, proximoTesteHidrostatico: f.proximaData }),
  };
}

/** Datas implausíveis ou anteriores às da ficha. É só um aviso: não impede salvar. */
export function avisosManutencao(visto: Partial<CamposExtintor>, novas: Datas, hoje: string): string[] {
  const mudadas = DATAS.filter((c) => c in novas && novas[c] !== visto[c]);
  const antigas = mudadas
    .filter((c) => (novas[c] ?? "") < (visto[c] ?? ""))
    .map((c) => `${CAMPOS_EXTINTOR[c]} fica anterior à que está na ficha (${formatarData(visto[c])}).`);
  return [...antigas, ...avisosDatas({ ...visto, ...novas }, mudadas, hoje)];
}
