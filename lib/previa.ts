// Funções puras da tela de importação.
import type { ResultadoImportacao, Contagem } from "./gravar-importacao.ts";
import type { Aviso, Ignorado, PlanoImportacao, TipoAviso } from "./importar.ts";

/** Data de hoje do aparelho, 'YYYY-MM-DD'. toISOString daria o dia em UTC. */
export function dataLocal(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const chave = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** `valores` conta os conteúdos distintos da planilha, sem diferenciar acentos e maiúsculas. */
export function agruparAvisos(avisos: readonly Aviso[]): { tipo: TipoAviso; valores: number; avisos: Aviso[] }[] {
  const grupos = new Map<TipoAviso, Aviso[]>();
  for (const a of avisos) grupos.set(a.tipo, [...(grupos.get(a.tipo) ?? []), a]);
  return [...grupos].map(([tipo, lista]) => ({
    tipo,
    valores: new Set(lista.flatMap((a) => (a.valor ? [chave(a.valor)] : []))).size,
    avisos: lista,
  }));
}

/** A linha precisa de alguma atenção. Já cadastrada ou excluída pela pessoa, não. */
export const comPendencia = (i: Ignorado) => i.motivo !== "ja_existe" && i.motivo !== "excluida";

/** O que falta resolver para as linhas ignoradas entrarem. */
export function pendencias(ignorados: readonly Ignorado[]): string[] {
  const n = (...motivos: Ignorado["motivo"][]) => ignorados.filter((i) => motivos.includes(i.motivo)).length;
  const frase = (q: number, um: string, varias: string) => (q === 0 ? [] : [q === 1 ? `1 linha ${um}` : `${q} linhas ${varias}`]);
  return [
    ...frase(n("tipo_pendente"), "precisa de tipo.", "precisam de tipo."),
    ...frase(n("codigo_repetido"), "tem número repetido. Exclua a que sobra.", "têm número repetido. Exclua as que sobram."),
    ...frase(n("codigo_invalido", "sem_local"), "precisa de correção na planilha.", "precisam de correção na planilha."),
  ];
}

/** Nomes sugeridos que ainda não estão na lista. */
export function nomesNovos(atuais: readonly string[], sugeridos: readonly string[]): string[] {
  const tem = new Set(atuais.map(chave));
  return sugeridos.filter((n) => !tem.has(chave(n)));
}

/** A parte do plano que falhou, para tentar de novo. */
export function faltantes(plano: Pick<PlanoImportacao, "locais" | "extintores">, r: ResultadoImportacao) {
  const falhou = (c: Contagem) => new Set(c.falhas.map((f) => f.linha));
  const [locais, extintores] = [falhou(r.locais), falhou(r.extintores)];
  return {
    locais: plano.locais.filter((l) => locais.has(l.linha)),
    extintores: plano.extintores.filter((e) => extintores.has(e.linha)),
  };
}

/** Junta a nova tentativa ao que já tinha sido feito: só as falhas novas continuam. */
export function somarTentativa(antes: ResultadoImportacao, depois: ResultadoImportacao): ResultadoImportacao {
  const somar = (a: Contagem, d: Contagem): Contagem => ({
    criados: a.criados + d.criados,
    pulados: a.pulados + d.pulados,
    falhas: d.falhas,
  });
  return { locais: somar(antes.locais, depois.locais), extintores: somar(antes.extintores, depois.extintores) };
}
