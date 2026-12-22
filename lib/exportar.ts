// Planilha exportada. Carregue com import() na tela: a biblioteca de planilhas é grande.
import { utils, writeFileXLSX, type CellObject, type WorkBook } from "xlsx";
import { formatarData } from "./formato.ts";
import {
  CAMPOS_EXTINTOR, ITENS_CHECKLIST, RESPOSTAS, SITUACOES, SITUACOES_INSPECAO, TIPOS_EXTINTOR, TIPOS_LOCAL, TIPOS_MANUTENCAO,
  type Extintor, type Inspecao, type ItemChecklist, type Local, type Manutencao,
} from "./tipos.ts";
import { DATAS } from "./validar.ts";

/** Número de série do Excel montado em UTC: o fuso não mexe no dia nem na hora informados. */
function serial(a: number, mes: number, d: number, h = 0, min = 0): number {
  return (Date.UTC(a, mes, d, h, min) - Date.UTC(1899, 11, 30)) / 86_400_000;
}

/** Só estes objetos entram como célula; qualquer outro, vindo do banco, vira texto. */
const celulas = new WeakSet<object>();
function data(v: number, z: string): CellObject {
  const c: CellObject = { t: "n", v, z };
  celulas.add(c);
  return c;
}

function dia(texto: string | null | undefined): CellObject | string | null {
  if (!texto) return null;
  if (typeof texto !== "string") return JSON.stringify(texto);
  const [a, m, d] = texto.split("-").map(Number);
  return data(serial(a, m - 1, d), "dd/mm/yyyy");
}

/** Momento no fuso do aparelho. */
function momento(t: { toDate(): Date } | null | undefined): CellObject | string | null {
  if (!t) return null;
  if (typeof t.toDate !== "function") return JSON.stringify(t);
  const d = t.toDate();
  return data(serial(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()), "dd/mm/yyyy hh:mm");
}

/** 32.767 é o máximo de uma célula: acima disso o arquivo inteiro falha. */
function celula(v: unknown) {
  if (v === null || v === undefined) return null;
  if (typeof v === "object" && celulas.has(v)) return v;
  if (typeof v === "object") v = JSON.stringify(v);
  return typeof v === "string" ? v.slice(0, 32767) : v;
}

type Celula = string | number | CellObject | null | undefined;
type Colunas<T> = [titulo: string, largura: number, valor: (x: T) => Celula][];

// Texto vira célula de texto (t "s"), nunca fórmula, mesmo começando com "=".
function aba<T>(wb: WorkBook, nome: string, linhas: readonly T[], colunas: Colunas<T>) {
  const ws = utils.aoa_to_sheet([colunas.map((c) => c[0]), ...linhas.map((x) => colunas.map((c) => celula(c[2](x))))]);
  ws["!cols"] = colunas.map((c) => ({ wch: c[1] }));
  utils.book_append_sheet(wb, ws, nome);
}

export function montarPlanilha(
  extintores: readonly Extintor[],
  locais: readonly (Local & { id: string })[],
  inspecoes: readonly (Inspecao & { codigo: string })[],
  manutencoes: readonly (Manutencao & { codigo: string })[],
): WorkBook {
  const porId = new Map(locais.map((l) => [l.id, l]));
  const porCodigo = new Map(extintores.map((x) => [x.codigo, x]));
  const localDe = (codigo: string) => porId.get(porCodigo.get(codigo)?.localId ?? "")?.nome ?? "Local excluído";
  const wb = utils.book_new();

  aba(wb, "Extintores", extintores, [
    ["Código", 10, (x) => x.codigo],
    [CAMPOS_EXTINTOR.localId, 24, (x) => porId.get(x.localId)?.nome ?? "Local excluído"],
    ["Tipo de local", 14, (x) => TIPOS_LOCAL[porId.get(x.localId)?.tipo as keyof typeof TIPOS_LOCAL]],
    ["Unidade do local", 18, (x) => porId.get(x.localId)?.unidade],
    ["Setor", 18, (x) => porId.get(x.localId)?.setor],
    [CAMPOS_EXTINTOR.localDescricao, 24, (x) => x.localDescricao],
    [CAMPOS_EXTINTOR.tipo, 18, (x) => TIPOS_EXTINTOR[x.tipo] ?? x.tipo],
    [CAMPOS_EXTINTOR.capacidadeExtintora, 20, (x) => x.capacidadeExtintora],
    [CAMPOS_EXTINTOR.carga, 8, (x) => x.carga],
    [CAMPOS_EXTINTOR.unidade, 16, (x) => x.unidade],
    [CAMPOS_EXTINTOR.patrimonio, 14, (x) => x.patrimonio],
    [CAMPOS_EXTINTOR.fabricante, 18, (x) => x.fabricante],
    [CAMPOS_EXTINTOR.numeroCilindro, 20, (x) => x.numeroCilindro],
    [CAMPOS_EXTINTOR.anoFabricacao, 18, (x) => x.anoFabricacao],
    [CAMPOS_EXTINTOR.seloInmetro, 16, (x) => x.seloInmetro],
    ...DATAS.map((c): Colunas<Extintor>[number] => [CAMPOS_EXTINTOR[c], 26, (x) => dia(x[c])]),
    [CAMPOS_EXTINTOR.situacao, 16, (x) => SITUACOES[x.situacao] ?? x.situacao],
    ["Última inspeção", 18, (x) => momento(x.ultimaInspecao)],
    ["Situação da inspeção", 20, (x) => x.situacaoInspecao && SITUACOES_INSPECAO[x.situacaoInspecao]],
    ["Datas para revisar", 18, (x) => (x.datasParaRevisar ? "Sim" : "Não")],
  ]);

  aba(wb, "Inspeções do mês", inspecoes, [
    ["Código", 10, (i) => i.codigo],
    ["Local", 24, (i) => localDe(i.codigo)],
    ["Registrada em", 18, (i) => momento(i.data)],
    ["Inspecionado por", 20, (i) => i.inspecionadoPor],
    ["Resultado", 12, (i) => SITUACOES_INSPECAO[i.resultado] ?? i.resultado],
    ...(Object.keys(ITENS_CHECKLIST) as ItemChecklist[]).map((item): Colunas<Inspecao & { codigo: string }>[number] => [
      // Em CO2 o item do manômetro é o peso, e a coluna serve aos dois.
      item === "pressao" ? "Manômetro na faixa verde / peso (CO2)" : ITENS_CHECKLIST[item],
      36,
      (i) => RESPOSTAS[i.checklist[item]],
    ]),
    ["Observação", 40, (i) => i.observacao],
    ["Datas alteradas", 60, (i) =>
      DATAS.filter((c) => i.datasAlteradas && c in i.datasAlteradas)
        .map((c) => `${CAMPOS_EXTINTOR[c]}: ${formatarData(i.datasAnteriores?.[c])} → ${formatarData(i.datasAlteradas![c])}`)
        .join("; ")],
  ]);

  const teste = (m: Manutencao) => m.tipo === "nivel3_teste_hidrostatico";
  aba(wb, "Manutenções", manutencoes, [
    ["Código", 10, (m) => m.codigo],
    ["Local atual", 24, (m) => localDe(m.codigo)],
    ["Data do serviço", 16, (m) => dia(m.dataServico)],
    ["Tipo", 30, (m) => TIPOS_MANUTENCAO[m.tipo] ?? m.tipo],
    ["Próxima recarga", 18, (m) => dia(teste(m) ? m.proximaRecarga : m.proximaData)],
    ["Próximo teste hidrostático", 26, (m) => (teste(m) ? dia(m.proximaData) : null)],
    ["Empresa", 24, (m) => m.empresa],
    ["Número da OS", 16, (m) => m.numeroOS],
    ["Observação", 40, (m) => m.observacao],
    ["Extintor novo", 14, (m) => m.novoCodigo],
    ["Registrado por", 20, (m) => m.registradoPor],
    ["Registrada em", 18, (m) => momento(m.data)],
  ]);
  return wb;
}

/** Baixa o arquivo. `hoje` é 'YYYY-MM-DD'. */
export function baixarPlanilha(...[extintores, locais, inspecoes, manutencoes, hoje]: [...Parameters<typeof montarPlanilha>, hoje: string]) {
  writeFileXLSX(montarPlanilha(extintores, locais, inspecoes, manutencoes), `extintores-${hoje}.xlsx`, { compression: true });
}
