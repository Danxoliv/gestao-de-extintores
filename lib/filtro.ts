// Filtros do início. Vão no endereço e seguem para a ficha, que usa os mesmos para achar o próximo pendente.
import { combina, nomeDoLocal } from "./formato.ts";
import { doContador, inspecaoPendente, porVencimento, statusDe, veiculosSemExtintor, vencimento, type Contador } from "./status.ts";
import { TIPOS_EXTINTOR, type Extintor, type Local } from "./tipos.ts";

export type Selecao = Contador | "veiculos";

export const CONTADORES: Record<Selecao, string> = {
  vencido: "Vencidos",
  inspecao_pendente: "Inspeção pendente",
  vence_em_breve: "Vencem em breve",
  sem_data: "Sem data",
  atencao: "Com problema na inspeção",
  datas_alteradas: "Datas para revisar",
  em_dia: "Em dia",
  veiculos: "Veículos sem extintor",
};

const CAMPOS = ["contador", "unidade", "local", "tipo", "busca", "ordem"] as const;
/** Como está no endereço, ainda sem conferir. Vazio é "todos". */
export type Filtro = Record<(typeof CAMPOS)[number], string>;

export function lerFiltro(params: { get(nome: string): string | null }): Filtro {
  return Object.fromEntries(CAMPOS.map((c) => [c, params.get(c) ?? ""])) as Filtro;
}

/** "?unidade=Norte" ou vazio. Só leva os filtros: junte sempre depois de um caminho do app. */
export function consultaDe(filtro: Partial<Filtro>): string {
  const texto = String(new URLSearchParams(CAMPOS.flatMap((c) => (filtro[c] ? [[c, filtro[c]]] : []))));
  return texto && `?${texto}`;
}

type ComId<T> = T & { id: string };

/** Lista filtrada, os valores que valeram e as opções de cada filtro. */
export function filtrar(
  filtro: Filtro,
  extintores: readonly ComId<Extintor>[],
  locais: readonly ComId<Local>[],
  hoje: string,
  diasAviso: number,
) {
  // Um valor que não existe nos dados vale como "todos".
  const contador = Object.hasOwn(CONTADORES, filtro.contador) ? (filtro.contador as Selecao) : null;
  const unidades = [...new Set(locais.flatMap((l) => l.unidade || []))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const unidade = unidades.includes(filtro.unidade) ? filtro.unidade : "";
  const locaisDaUnidade = locais.filter((l) => !unidade || l.unidade === unidade);
  const local = locaisDaUnidade.some((l) => l.id === filtro.local) ? filtro.local : "";
  const tipos = Object.entries(TIPOS_EXTINTOR).filter(([t]) => extintores.some((x) => x.tipo === t));
  const tipo = tipos.some(([t]) => t === filtro.tipo) ? filtro.tipo : "";

  const idsLocais = new Set(locaisDaUnidade.filter((l) => !local || l.id === local).map((l) => l.id));
  const base = extintores.filter(
    (x) => ((!unidade && !local) || idsLocais.has(x.localId)) && (!tipo || x.tipo === tipo),
  );
  // Veículo sem extintor não tem tipo: o filtro de tipo não se aplica a ele.
  const veiculos = veiculosSemExtintor(locais, extintores).filter((l) => idsLocais.has(l.id));

  const nomes = new Map(locais.map((l) => [l.id, l.nome]));
  const lista = (contador && contador !== "veiculos" ? doContador(base, contador, hoje, diasAviso) : [...base])
    .filter((x) => combina(filtro.busca, [x.id, x.patrimonio, nomes.get(x.localId)]))
    .sort(porVencimento);

  const filtros = [unidade, local, tipo].filter(Boolean).length;
  return {
    contador, unidade, local, tipo, unidades, locaisDaUnidade, tipos, base, veiculos, lista,
    /** Quantos filtros além do contador e da busca. */
    filtros,
    ativo: filtros > 0 || !!contador || !!filtro.busca,
  };
}

const comparar = (a?: string | null, b?: string | null) => (a ?? "").localeCompare(b ?? "", "pt-BR", { numeric: true });

const COLUNAS = ["codigo", "tipo", "local", "data", "situacao"] as const;
export type Coluna = (typeof COLUNAS)[number];

/** "-data" é decrescente. O que não for coluna vale como a ordem padrão: data, crescente. */
export function lerOrdem(texto: string): { coluna: Coluna; desc: boolean } {
  const desc = texto.startsWith("-");
  const coluna = COLUNAS.find((c) => c === texto.slice(desc ? 1 : 0));
  return coluna ? { coluna, desc } : { coluna: "data", desc: false };
}

/** Ordem da tabela. Sem data fica sempre no fim; o empate fica na ordem recebida, que é a de vencimento. */
export function ordenar<T extends ComId<Extintor>>(
  lista: readonly T[],
  ordem: string,
  locais: readonly ComId<Local>[],
  hoje: string,
  diasAviso: number,
): T[] {
  const { coluna, desc } = lerOrdem(ordem);
  const nomes = new Map(locais.map((l) => [l.id, nomeDoLocal(l)]));
  // Na situação, crescente é do mais urgente para o menos.
  const urgencia = ["vencido", "vence_em_breve", "sem_data", "em_dia", "fora"];
  const chaves: Record<Coluna, (x: T) => string | null | undefined> = {
    codigo: (x) => x.id,
    tipo: (x) => TIPOS_EXTINTOR[x.tipo] ?? x.tipo,
    local: (x) => nomes.get(x.localId) ?? "Local excluído",
    data: (x) => vencimento(x).data,
    situacao: (x) => String(urgencia.indexOf(x.situacao === "fora_de_uso" ? "fora" : statusDe(x, hoje, diasAviso))),
  };
  const chave = chaves[coluna];
  return [...lista].sort((a, b) => {
    const [ka, kb] = [chave(a), chave(b)];
    return Number(!ka) - Number(!kb) || (desc ? -1 : 1) * comparar(ka, kb);
  });
}

/** Um grupo por local, na ordem de unidade e nome. Dentro do grupo fica a ordem recebida. */
export function agruparPorLocal<T extends Pick<Extintor, "localId">>(lista: readonly T[], locais: readonly ComId<Local>[]) {
  const porId = new Map(locais.map((l) => [l.id, l]));
  const grupos = new Map<string, { local?: ComId<Local>; itens: T[] }>();
  for (const x of lista) {
    const local = porId.get(x.localId);
    const grupo = grupos.get(local?.id ?? "") ?? { local, itens: [] };
    grupo.itens.push(x);
    grupos.set(local?.id ?? "", grupo);
  }
  return [...grupos.values()]
    .sort(({ local: a }, { local: b }) =>
      // Sem unidade depois das unidades; local excluído no fim.
      Number(!a) - Number(!b) || Number(!a?.unidade) - Number(!b?.unidade) ||
      comparar(a?.unidade, b?.unidade) || comparar(a?.nome, b?.nome) || comparar(a?.setor, b?.setor))
    .map(({ local, itens }) => {
      if (!local) return { id: "", titulo: "Local excluído", itens };
      // O setor só entra para distinguir locais de mesmo nome.
      const repetido = locais.some((l) => l.id !== local.id && l.nome === local.nome && (l.unidade || "") === (local.unidade || ""));
      return { id: local.id, titulo: [local.unidade || "Sem unidade", local.nome, repetido && local.setor].filter(Boolean).join(" · "), itens };
    });
}

/**
 * Com inspeção pendente, sem o `atual`, na ordem de visita: mesmo local, os outros locais da unidade e o resto. Um local
 * por vez, na ordem da lista agrupada; dentro dele, por vencimento.
 */
export function proximosPendentes<T extends Pick<ComId<Extintor>, "id" | "localId" | "situacao" | "ultimaInspecao" | "proximaRecarga" | "proximoTesteHidrostatico">>(
  lista: readonly T[],
  atual: Pick<T, "id" | "localId">,
  locais: readonly ComId<Local>[],
  hoje: string,
): T[] {
  const unidades = new Map(locais.map((l) => [l.id, l.unidade]));
  const unidade = unidades.get(atual.localId);
  const distancia = (x: T) =>
    x.localId === atual.localId ? 0 : unidade && unidades.get(x.localId) === unidade ? 1 : 2;
  const pendentes = lista
    .filter((x) => x.id !== atual.id && inspecaoPendente(x, new Date(`${hoje}T12:00`)))
    .sort(porVencimento);
  // O sort é estável: só traz para a frente o local e a unidade atuais.
  return agruparPorLocal(pendentes, locais).flatMap((g) => g.itens).sort((a, b) => distancia(a) - distancia(b));
}
