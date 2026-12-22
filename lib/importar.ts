import { normalizarCodigo } from "./codigo.ts";
import type { LinhaBruta } from "./planilha.ts";
import type { CamposExtintor, Local, SituacaoInspecao, TipoExtintor, TipoLocal } from "./tipos.ts";
import { dataValida } from "./validar.ts";

/** Escolhas da pessoa na prévia, pelo número da linha. */
export type Ajuste = { tipo?: TipoExtintor | "sem_extintor"; excluir?: boolean };
export type Ajustes = Readonly<Record<number, Ajuste>>;

export type LocalExistente = Local & { id: string };
export type LocalNovo = LocalExistente & { linha: number };
export type ExtintorNovo = CamposExtintor & { linha: number; codigo: string; situacaoInspecao: SituacaoInspecao | null };

export type TipoAviso =
  | "patrimonio_repetido" | "serie_repetida" | "sem_recarga" | "apto_vencido" | "setor_incomum"
  | "sem_extintor" | "tipo_desconhecido" | "valor_desconhecido" | "veiculo_divergente";
/** `codigo` é null quando o Nº é inválido. `valor` é o conteúdo da planilha que causou o aviso. */
export type Aviso = { linha: number; codigo: string | null; tipo: TipoAviso; mensagem: string; valor?: string };

/** "tipo_pendente" se resolve com um ajuste; "ja_existe" e "excluida" não são erros. */
export type MotivoIgnorado = "excluida" | "codigo_invalido" | "codigo_repetido" | "ja_existe" | "tipo_pendente" | "sem_local";
export type Ignorado = { linha: number; codigo: string | null; motivo: MotivoIgnorado; mensagem: string };

export type PlanoImportacao = {
  /** Só os que precisam ser criados. */
  locais: LocalNovo[];
  extintores: ExtintorNovo[];
  avisos: Aviso[];
  ignorados: Ignorado[];
  /** Sugestão para config/app.nomesEquipe, a partir dos responsáveis. */
  nomesEquipe: string[];
};

const TIPOS: Record<string, TipoExtintor | "sem_extintor"> = {
  abc: "pqs_abc", bc: "pqs_bc", em: "espuma", na: "sem_extintor",
};
const CONDICOES: Record<string, SituacaoInspecao> = { apto: "ok", inapto: "atencao" };
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Remove espaços e tabulações; vazio e "S/I" viram null. */
function texto(v: string | number | null): string | null {
  const t = String(v ?? "").replace(/\s+/g, " ").trim();
  return t === "" || /^s\s?\/\s?i$/i.test(t) ? null : t;
}

const semAcento = (t: string | null | undefined) =>
  (t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Último dia do mês. Aceita aaaa-mm-dd, dd/mm/aaaa, mm/aaaa e ago/27 (como o Excel exporta em CSV). */
export function fimDoMes(t: string): string | null {
  let ano: number, mes: number;
  let m: RegExpExecArray | null;
  if (dataValida(t)) [ano, mes] = t.split("-").map(Number);
  else if ((m = /^(?:(\d{1,2})\/)?(\d{1,2})\/(\d{4})$/.exec(t))) {
    [ano, mes] = [Number(m[3]), Number(m[2])];
    if (!dataValida(`${m[3]}-${m[2].padStart(2, "0")}-${(m[1] ?? "1").padStart(2, "0")}`)) return null;
  } else if ((m = /^([a-z]{3})\.?[-/ ](\d{4}|\d{2})$/i.exec(t)) && MESES.includes(m[1].toLowerCase()))
    [ano, mes] = [Number(m[2].padStart(4, "20")), MESES.indexOf(m[1].toLowerCase()) + 1];
  else return null;
  const dia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return `${ano}-${String(mes).padStart(2, "0")}-${dia}`;
}

/** Id fixo do local importado: repetir a importação cai no mesmo documento. Veículo é identificado só pelo nome. */
function idLocal(l: { tipo: TipoLocal; nome: string; unidade?: string | null; setor?: string | null }): string {
  const partes = l.tipo === "veiculo" ? [l.tipo, l.nome] : [l.tipo, l.nome, l.unidade, l.setor];
  return ["imp", ...partes.map((p) => encodeURIComponent(semAcento(p)))].join("|");
}

function agrupar<T>(itens: T[], chave: (i: T) => string | null): Map<string, T[]> {
  const grupos = new Map<string, T[]>();
  for (const i of itens) {
    const c = chave(i);
    if (!c) continue;
    const grupo = grupos.get(c);
    if (grupo) grupo.push(i);
    else grupos.set(c, [i]);
  }
  return grupos;
}

const tipoDaPlanilha = (l: LinhaBruta) => TIPOS[semAcento(texto(l.tipo)).replace("/", "")] as (typeof TIPOS)[string] | undefined;

/** Linhas com o mesmo tipo não reconhecido. `valor` é o texto da primeira, ou null se está vazio. */
export type GrupoTipo = { chave: string; valor: string | null; linhas: number[] };

/**
 * Para escolher o tipo uma vez por valor da planilha. Ficam de fora as linhas com tipo escolhido à parte, que prevalece,
 * e as que a escolha não pode mudar: excluídas, com Nº inválido ou já cadastradas.
 */
export function gruposDeTipo(linhas: readonly LinhaBruta[], codigos: Iterable<string>, ajustes: Ajustes): GrupoTipo[] {
  const existentes = new Set(codigos);
  const grupos = new Map<string, GrupoTipo>();
  for (const l of linhas) {
    const codigo = normalizarCodigo(String(l.numero ?? ""));
    if (tipoDaPlanilha(l) || ajustes[l.linha]?.tipo || ajustes[l.linha]?.excluir || !codigo || existentes.has(codigo)) continue;
    const valor = texto(l.tipo);
    const chave = semAcento(valor);
    const grupo = grupos.get(chave) ?? { chave, valor, linhas: [] };
    grupo.linhas.push(l.linha);
    grupos.set(chave, grupo);
  }
  return [...grupos.values()];
}

/** Os ajustes por linha mais o tipo escolhido para cada grupo. */
export function comGrupos(ajustes: Ajustes, grupos: readonly GrupoTipo[], escolhas: Readonly<Record<string, Ajuste["tipo"]>>): Ajustes {
  const todos: Record<number, Ajuste> = { ...ajustes };
  for (const { chave, linhas } of grupos)
    if (escolhas[chave]) for (const n of linhas) todos[n] = { ...todos[n], tipo: escolhas[chave] };
  return todos;
}

/**
 * Função pura: não grava nem altera o que recebe. A cada ajuste na prévia, chame de novo com as
 * mesmas linhas e os ajustes atualizados. `hoje` é 'YYYY-MM-DD'.
 */
export function planejarImportacao(
  linhas: readonly LinhaBruta[],
  existentes: { locais: readonly LocalExistente[]; codigos: Iterable<string> },
  hoje: string,
  ajustes: Ajustes = {},
): PlanoImportacao {
  const plano: PlanoImportacao = { locais: [], extintores: [], avisos: [], ignorados: [], nomesEquipe: [] };
  const codigos = new Set(existentes.codigos);

  const todas = linhas.map((l) => {
    const referencia = texto(l.referencia);
    return {
      linha: l.linha,
      original: l,
      codigo: normalizarCodigo(String(l.numero ?? "")),
      tipo: ajustes[l.linha]?.tipo ?? tipoDaPlanilha(l),
      veiculo: /carreta|cavalo|escavadeira/.test(semAcento(referencia)),
      referencia,
      unidade: texto(l.unidade),
      setor: texto(l.setor),
      patrimonio: texto(l.patrimonio),
      serie: texto(l.serie),
    };
  });
  type Linha = (typeof todas)[number];
  const ativas = todas.filter((l) => !ajustes[l.linha]?.excluir);

  const porCodigo = agrupar(ativas, (l) => l.codigo);
  const porPatrimonio = agrupar(ativas, (l) => semAcento(l.patrimonio));
  const porSerie = agrupar(ativas, (l) => (l.tipo === "sem_extintor" ? null : semAcento(l.serie)));
  // Para cada setor, quantas linhas há em cada unidade.
  const porSetor = new Map([...agrupar(ativas, (l) => semAcento(l.setor))].map(([setor, grupo]) => {
    const quantas = new Map([...agrupar(grupo, (l) => semAcento(l.unidade))].map(([u, g]) => [u, g.length]));
    return [setor, { quantas, maior: Math.max(0, ...quantas.values()) }];
  }));

  const locais = new Map<string, LocalExistente>();
  // O id também conta: um local importado e depois renomeado continua sendo o mesmo.
  for (const l of existentes.locais) for (const c of [l.id, idLocal(l)]) if (!locais.has(c)) locais.set(c, l);
  const primeiraDoVeiculo = new Map<string, Linha>();

  for (const l of todas) {
    const { linha, codigo } = l;
    const ignorar = (motivo: MotivoIgnorado, mensagem: string) => plano.ignorados.push({ linha, codigo, motivo, mensagem });
    const avisar = (tipo: TipoAviso, mensagem: string, valor?: string | null) =>
      plano.avisos.push({ linha, codigo, tipo, mensagem, ...(valor ? { valor } : {}) });
    const outras = (grupo: Linha[]) => grupo.filter((o) => o !== l).slice(0, 5).map((o) => o.linha).join(", ");

    if (ajustes[linha]?.excluir) { ignorar("excluida", "Linha excluída da importação."); continue; }
    if (!codigo) { ignorar("codigo_invalido", "Nº vazio ou inválido."); continue; }
    const mesmoCodigo = porCodigo.get(codigo)!;
    if (mesmoCodigo.length > 1) { ignorar("codigo_repetido", `Nº repetido na linha ${outras(mesmoCodigo)}.`); continue; }
    if (l.tipo !== "sem_extintor" && codigos.has(codigo)) { ignorar("ja_existe", `${codigo} já está cadastrado.`); continue; }

    const mesmoPatrimonio = porPatrimonio.get(semAcento(l.patrimonio)) ?? [];
    if (mesmoPatrimonio.length > 1)
      avisar("patrimonio_repetido", `Patrimônio repetido na linha ${outras(mesmoPatrimonio)}.`, l.patrimonio);

    const setor = porSetor.get(semAcento(l.setor));
    if (setor && (setor.quantas.get(semAcento(l.unidade)) ?? Infinity) < setor.maior)
      avisar("setor_incomum", `O setor "${l.setor}" costuma ficar em outra unidade.`, l.unidade);

    if (!l.tipo) {
      const valor = texto(l.original.tipo);
      avisar("tipo_desconhecido", valor ? `Tipo "${valor}" desconhecido. Escolha o tipo.` : "Sem tipo. Escolha o tipo.", valor);
      ignorar("tipo_pendente", "Escolha o tipo para importar esta linha.");
      continue;
    }

    const nome = l.veiculo ? l.patrimonio : l.referencia;
    if (!nome) {
      ignorar("sem_local", l.veiculo ? "Veículo sem Nº Patrimônio." : "Sem ponto de referência.");
      continue;
    }
    const novo: Local = {
      nome, tipo: l.veiculo ? "veiculo" : "ponto", unidade: l.unidade, setor: l.setor,
      // No veículo o nome é o patrimônio; a referência diz se é carreta, cavalo etc.
      observacao: l.veiculo ? l.referencia : null,
    };
    const id = idLocal(novo);
    let local = locais.get(id);
    if (!local) {
      local = { ...novo, id };
      locais.set(id, local);
      plano.locais.push({ ...novo, id, linha });
    }
    if (l.veiculo) {
      const primeira = primeiraDoVeiculo.get(id) ?? l;
      primeiraDoVeiculo.set(id, primeira);
      if (semAcento(primeira.unidade) !== semAcento(l.unidade) || semAcento(primeira.setor) !== semAcento(l.setor))
        avisar("veiculo_divergente", `Unidade ou setor diferente da linha ${primeira.linha} para o mesmo veículo.`, nome);
    }

    if (l.tipo === "sem_extintor") { avisar("sem_extintor", "Sem extintor: só o local será cadastrado."); continue; }

    const mesmaSerie = porSerie.get(semAcento(l.serie)) ?? [];
    if (mesmaSerie.length > 1) avisar("serie_repetida", `Nº de Série repetido na linha ${outras(mesmaSerie)}.`, l.serie);

    const lerData = (v: string | number | null, coluna: string) => {
      const t = texto(v);
      const data = t && fimDoMes(t);
      if (t && !data) avisar("valor_desconhecido", `${coluna}: data não reconhecida. Ficará vazia.`, t);
      return data || null;
    };
    const proximaRecarga = lerData(l.original.recarga, "Prox. 2° nivel");
    const proximoTesteHidrostatico = lerData(l.original.testeHidrostatico, "Prox. 3° Nível");
    if (!proximaRecarga) avisar("sem_recarga", "Sem data da próxima recarga.");

    const condicao = texto(l.original.condicao);
    const situacaoInspecao = CONDICOES[semAcento(condicao)] ?? null;
    if (!situacaoInspecao) avisar("valor_desconhecido", "Condição: esperado Apto ou Inapto. Ficará vazia.", condicao);
    if (situacaoInspecao === "ok" && [proximaRecarga, proximoTesteHidrostatico].some((d) => d && d < hoje))
      avisar("apto_vencido", "Marcado como Apto, mas está vencido.");

    const capacidade = texto(l.original.capacidade);
    const medida = /^(\d+(?:[.,]\d+)?) ?(kg|l)$/i.exec(capacidade ?? "");
    const carga = medida ? Number(medida[1].replace(",", ".")) : 0;
    if (capacidade && !carga) avisar("valor_desconhecido", "Capacidade não reconhecida. Ficará vazia.", capacidade);

    plano.extintores.push({
      linha,
      codigo,
      localId: local.id,
      tipo: l.tipo,
      carga: carga || null,
      unidade: carga ? (medida![2].toLowerCase() === "kg" ? "kg" : "L") : null,
      patrimonio: l.veiculo ? null : l.patrimonio,
      numeroCilindro: l.serie,
      seloInmetro: texto(l.original.selo),
      proximaRecarga,
      proximoTesteHidrostatico,
      situacao: "ativo",
      situacaoInspecao,
    });
  }

  plano.nomesEquipe = [...agrupar(ativas.map((l) => texto(l.original.responsavel)), semAcento).values()].map((g) => g[0]!);
  return plano;
}
