import {
  collection, doc, getDocsFromServer, orderBy, query, serverTimestamp,
  type Firestore, type Transaction,
} from "firebase/firestore";
import { proximoCodigo } from "./codigo.ts";
import { novoExtintor } from "./extintores.ts";
import { alterarNaTransacao, camposMudados, exigirLocal } from "./historico.ts";
import { dataLocal } from "./previa.ts";
import { transacao } from "./transacao.ts";
import {
  CAMPOS_EXTINTOR, TIPOS_MANUTENCAO,
  type CampoExtintor, type CamposExtintor, type Historico, type Manutencao, type TipoManutencao,
} from "./tipos.ts";
import { dataValida, ErroDados, limpar } from "./validar.ts";

type PedidoBase = {
  /** Gere uma vez por formulário, com doc(collection(db, "extintores", codigo, "manutencoes")).id, e repita nas novas tentativas. */
  id: string;
  codigo: string;
  /** Dia em que o serviço foi feito, 'YYYY-MM-DD'. O momento do registro é o do servidor. */
  dataServico: string;
  empresa?: string | null;
  numeroOS?: string | null;
  observacao?: string | null;
  /** Nome escolhido na lista da equipe. */
  registradoPor: string;
  uid: string;
};

export type PedidoManutencao = PedidoBase & {
  tipo: Exclude<TipoManutencao, "substituicao">;
  /** Da etiqueta. Obrigatória na recarga e no teste hidrostático; proibida no nível 1. */
  proximaData?: string | null;
  /** Só no teste hidrostático: preencha se a recarga foi feita junto, na mesma data de serviço. */
  proximaRecarga?: string | null;
  /** Se estava em manutenção, volta para ativo. Sem isto, a situação não muda. */
  voltarAtivo?: boolean;
  /** Ficha como estava ao abrir o formulário. Não atualize nas novas tentativas: é o que detecta conflito e repetição. */
  visto: Partial<CamposExtintor>;
};

export type PedidoSubstituicao = PedidoBase & {
  /** Ficha do antigo como estava ao abrir o formulário. Não atualize nas novas tentativas. */
  visto: Partial<CamposExtintor> & Pick<CamposExtintor, "localId">;
  /** Dados do cilindro novo. Ele entra como ativo, no local do antigo. */
  novo: Omit<CamposExtintor, "localId" | "localDescricao" | "situacao">;
  /** Para onde vai o antigo. */
  destino: "fora_de_uso" | { localId: string; localDescricao?: string | null };
  /** Todos os códigos já cadastrados, da lista da tela. Se o próximo já estiver ocupado, usa o seguinte. */
  codigos: string[];
};

// Sem `data`, que é do servidor, nem `novoCodigo`, que o pedido não conhece.
const CHAVES: (keyof Manutencao)[] = [
  "uid", "registradoPor", "tipo", "dataServico", "proximaData", "proximaRecarga", "empresa", "numeroOS", "observacao",
];

function preparar(p: PedidoBase, tipo: TipoManutencao, proximaData: string | null, proximaRecarga: string | null): Omit<Manutencao, "data"> {
  if (!dataValida(p.dataServico)) throw new ErroDados("invalido", "Informe a data do serviço.");
  if (p.dataServico > dataLocal()) throw new ErroDados("invalido", "A data do serviço não pode ser futura.");
  for (const d of [proximaData, proximaRecarga]) {
    if (d !== null && !dataValida(d)) throw new ErroDados("invalido", "Próxima data inválida.");
    if (d !== null && d <= p.dataServico) throw new ErroDados("invalido", "A próxima data deve ser depois da data do serviço.");
  }
  return {
    uid: p.uid, registradoPor: p.registradoPor.trim(), tipo, dataServico: p.dataServico, proximaData, proximaRecarga,
    empresa: limpar(p.empresa) as string | null,
    numeroOS: limpar(p.numeroOS) as string | null,
    observacao: limpar(p.observacao) as string | null,
    novoCodigo: null,
  };
}

const jaExiste = (onde: string) => new ErroDados("ja_existe", `Este registro já foi gravado com outros dados. Confira na ficha do ${onde}.`);

/** Devolve a manutenção se este pedido já foi gravado, ou null. O histórico tem o mesmo id da manutenção. */
async function jaGravada(
  tx: Transaction, db: Firestore, p: PedidoBase & { visto: Partial<CamposExtintor> },
  manutencao: Omit<Manutencao, "data">, mudanca: Partial<CamposExtintor>,
): Promise<Manutencao | null> {
  const gravada = (await tx.get(doc(db, "extintores", p.codigo, "manutencoes", p.id))).data() as Manutencao | undefined;
  if (!gravada) return null;
  const hist = (await tx.get(doc(db, "extintores", p.codigo, "historico", p.id))).data() as Historico | undefined;
  const feito = (hist?.alteracoes ?? []).map((a) => [a.campo, a.valorNovo]);
  const pedido = camposMudados(p.visto, mudanca).map((c) => [c, limpar(mudanca[c])]);
  if (JSON.stringify(gravada, CHAVES) !== JSON.stringify(manutencao, CHAVES) || JSON.stringify(feito) !== JSON.stringify(pedido))
    throw jaExiste(p.codigo);
  return gravada;
}

/**
 * Grava manutenção, extintor e, se algum campo mudou, histórico: tudo ou nada. Repetir com o mesmo id e
 * os mesmos dados não duplica. Não mexe em datasParaRevisar nem em situacaoInspecao: quem tira de
 * "Atenção" é a próxima inspeção. Lança ErroDados: "invalido" (inclusive fora de uso), "nao_encontrado",
 * "conflito" (como em alterarExtintor) ou "ja_existe" (o id já foi gravado com outros dados).
 */
export async function registrarManutencao(db: Firestore, p: PedidoManutencao): Promise<void> {
  if (!Object.hasOwn(TIPOS_MANUTENCAO, p.tipo) || (p.tipo as TipoManutencao) === "substituicao")
    throw new ErroDados("invalido", "Tipo de manutenção inválido.");
  const proximaData = limpar(p.proximaData) as string | null;
  const proximaRecarga = limpar(p.proximaRecarga) as string | null;
  const teste = p.tipo === "nivel3_teste_hidrostatico";
  if (p.tipo === "nivel1" && proximaData) throw new ErroDados("invalido", "A manutenção de 1º nível não tem próxima data.");
  if (p.tipo !== "nivel1" && !proximaData) throw new ErroDados("invalido", "Informe a próxima data que está na etiqueta.");
  if (!teste && proximaRecarga) throw new ErroDados("invalido", "A recarga junto só vale no teste hidrostático.");
  const manutencao = preparar(p, p.tipo, proximaData, proximaRecarga);

  const recarga = teste ? proximaRecarga : proximaData;
  const mudanca: Partial<CamposExtintor> = {
    ...(recarga && { ultimaRecarga: p.dataServico, proximaRecarga: recarga }),
    ...(teste && { ultimoTesteHidrostatico: p.dataServico, proximoTesteHidrostatico: proximaData }),
    ...(p.voltarAtivo && { situacao: "ativo" as const }),
  };
  await transacao(db, async (tx) => {
    if (await jaGravada(tx, db, p, manutencao, mudanca)) return;
    await alterarNaTransacao(tx, db, {
      codigo: p.codigo, visto: p.visto, novo: mudanca, conferir: Object.keys(mudanca) as CampoExtintor[],
      alteradoPor: p.registradoPor, uid: p.uid, origem: "manutencao", historicoId: p.id,
    });
    tx.set(doc(db, "extintores", p.codigo, "manutencoes", p.id), { ...manutencao, data: serverTimestamp() });
  });
}

/**
 * Cadastra o cilindro novo no local do antigo, tira o antigo de lá e grava o histórico e a manutenção
 * "substituicao" do antigo: tudo ou nada. Devolve o código do novo, que pode não ser o sugerido na tela.
 * Repetir com o mesmo id e os mesmos dados devolve o mesmo código, sem criar outro cilindro.
 * Lança os mesmos ErroDados de registrarManutencao.
 */
export async function substituirExtintor(db: Firestore, p: PedidoSubstituicao): Promise<string> {
  // Lista vazia ou incompleta sugeriria uma tag antiga.
  if (!p.codigos.includes(p.codigo)) throw new ErroDados("invalido", "Aguarde a lista de extintores carregar.");
  const manutencao = preparar(p, "substituicao", null, null);
  const mudanca: Partial<CamposExtintor> = p.destino === "fora_de_uso"
    ? { situacao: "fora_de_uso" }
    : { localId: p.destino.localId, localDescricao: p.destino.localDescricao };
  if (p.destino !== "fora_de_uso" && !camposMudados(p.visto, mudanca).includes("localId"))
    throw new ErroDados("invalido", "Escolha outro local para o extintor antigo.");
  const novo: CamposExtintor = {
    ...p.novo, localId: p.visto.localId, localDescricao: p.visto.localDescricao, situacao: "ativo",
  };

  return transacao(db, async (tx) => {
    const gravada = await jaGravada(tx, db, p, manutencao, mudanca);
    if (gravada) {
      const criado = (await tx.get(doc(db, "extintores", gravada.novoCodigo!))).data() as CamposExtintor | undefined;
      if (!criado || (Object.keys(CAMPOS_EXTINTOR) as CampoExtintor[]).some((c) => limpar(criado[c]) !== limpar(novo[c])))
        throw jaExiste(gravada.novoCodigo!);
      return gravada.novoCodigo!;
    }
    let codigo = proximoCodigo(p.codigos);
    while ((await tx.get(doc(db, "extintores", codigo))).exists()) codigo = proximoCodigo([codigo]);
    const extintor = novoExtintor({ ...novo, codigo, situacaoInspecao: null }, p.uid);
    await exigirLocal(tx, db, novo.localId);
    await alterarNaTransacao(tx, db, {
      codigo: p.codigo, visto: p.visto, novo: mudanca,
      conferir: [...(Object.keys(mudanca) as CampoExtintor[]), "localId", "localDescricao"],
      alteradoPor: p.registradoPor, uid: p.uid, origem: "manutencao", historicoId: p.id,
    });
    tx.set(doc(db, "extintores", codigo), extintor);
    tx.set(doc(db, "extintores", p.codigo, "manutencoes", p.id), { ...manutencao, novoCodigo: codigo, data: serverTimestamp() });
    return codigo;
  });
}

/**
 * Para a exportação: todas as manutenções dos extintores pedidos, da mais antiga à mais nova em cada um.
 * Consulta cada extintor para não exigir índice nem regra de collectionGroup. Custa uma leitura por
 * manutenção, e no mínimo uma por extintor. Sem internet, lança erro em vez de devolver só o cache.
 */
export async function manutencoesDe(db: Firestore, codigos: string[]): Promise<(Manutencao & { id: string; codigo: string })[]> {
  const listas = await Promise.all(codigos.map(async (codigo) => {
    const s = await getDocsFromServer(query(collection(db, "extintores", codigo, "manutencoes"), orderBy("data")));
    return s.docs.map((d) => ({ ...(d.data() as Manutencao), id: d.id, codigo }));
  }));
  return listas.flat();
}
