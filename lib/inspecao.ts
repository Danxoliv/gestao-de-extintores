import {
  collection, doc, getDocsFromServer, query, serverTimestamp, where,
  type Firestore,
} from "firebase/firestore";
import { alterarNaTransacao, camposMudados } from "./historico.ts";
import {
  ITENS_CHECKLIST, RESPOSTAS,
  type CamposExtintor, type Checklist, type Datas, type Extintor, type Inspecao, type ItemChecklist, type SituacaoInspecao, type TipoExtintor,
} from "./tipos.ts";
import { transacao } from "./transacao.ts";
import { DATAS, ErroDados, limpar } from "./validar.ts";

const ITENS = Object.keys(ITENS_CHECKLIST) as ItemChecklist[];

/** Texto do item na tela. CO2 não tem manômetro: confere-se o peso. */
export function rotuloItem(item: ItemChecklist, tipo: TipoExtintor): string {
  return item === "pressao" && tipo === "co2" ? "Peso dentro da tolerância" : ITENS_CHECKLIST[item];
}

export type PedidoInspecao = {
  /** Gere uma vez por formulário, com doc(collection(db, "extintores", codigo, "inspecoes")).id, e repita nas novas tentativas. */
  id: string;
  codigo: string;
  /** Pode vir incompleto da tela: aí é recusado. */
  checklist: Partial<Checklist>;
  /** Obrigatória se houver problema. */
  observacao?: string | null;
  /** Nome escolhido na lista da equipe. */
  inspecionadoPor: string;
  uid: string;
  /** Ficha como estava ao abrir o formulário. Não atualize nas novas tentativas: é o que detecta conflito e repetição. */
  visto: Partial<CamposExtintor>;
  novo: Datas;
};

/**
 * Grava inspeção, extintor e, se alguma data mudou, histórico: tudo ou nada. Repetir com o mesmo id e
 * os mesmos dados não duplica. Lança ErroDados: "invalido", "nao_encontrado", "conflito" (como em
 * alterarExtintor) ou "ja_existe" (o id já foi gravado com outros dados).
 */
export async function registrarInspecao(db: Firestore, p: PedidoInspecao): Promise<SituacaoInspecao> {
  if (!ITENS.every((i) => Object.hasOwn(RESPOSTAS, p.checklist[i] ?? "")))
    throw new ErroDados("invalido", "Responda todos os itens da inspeção.");
  const checklist = Object.fromEntries(ITENS.map((i) => [i, p.checklist[i]])) as Checklist;
  const resultado: SituacaoInspecao = ITENS.some((i) => checklist[i] === "problema") ? "atencao" : "ok";
  const observacao = limpar(p.observacao) as string | null;
  if (resultado === "atencao" && !observacao) throw new ErroDados("invalido", "Descreva o problema na observação.");
  if (Object.keys(p.novo).some((c) => !(DATAS as readonly string[]).includes(c)))
    throw new ErroDados("invalido", "A inspeção só pode alterar as datas.");

  const mudados = camposMudados(p.visto, p.novo);
  const valores = (de: Partial<CamposExtintor>): Datas | null =>
    mudados.length > 0 ? Object.fromEntries(mudados.map((c) => [c, limpar(de[c])])) : null;
  const inspecao: Omit<Inspecao, "data"> = {
    uid: p.uid, inspecionadoPor: p.inspecionadoPor.trim(), checklist, resultado, observacao,
    datasAlteradas: valores(p.novo), datasAnteriores: valores(p.visto),
  };
  // A lista de chaves deixa `data` de fora e fixa a ordem, que o Firestore não preserva.
  const chaves = [...Object.keys(inspecao), ...ITENS, ...DATAS];
  const ref = doc(db, "extintores", p.codigo, "inspecoes", p.id);

  return transacao(db, async (tx) => {
    const gravada = await tx.get(ref);
    if (gravada.exists()) {
      if (JSON.stringify(gravada.data(), chaves) === JSON.stringify(inspecao, chaves)) return resultado;
      throw new ErroDados("ja_existe", "Esta inspeção já foi gravada com outros dados. Confira na ficha do extintor.");
    }
    await alterarNaTransacao(tx, db, {
      codigo: p.codigo, visto: p.visto, novo: p.novo, alteradoPor: p.inspecionadoPor, uid: p.uid, origem: "inspecao",
      inspecao: {
        ultimaInspecao: serverTimestamp(), ultimaInspecaoId: p.id, situacaoInspecao: resultado,
        ...(mudados.length > 0 && { datasParaRevisar: true as const }),
      },
    });
    tx.set(ref, { ...inspecao, data: serverTimestamp() });
    return resultado;
  });
}

/**
 * Para a exportação: todas as inspeções do mês de `agora`, no fuso do aparelho. Só consulta quem foi inspecionado
 * no mês, então custa uma leitura por inspeção. Sem internet, lança erro em vez de devolver só o cache.
 */
export async function inspecoesDoMes(
  db: Firestore,
  extintores: readonly Pick<Extintor, "codigo" | "ultimaInspecao">[],
  agora: Date,
): Promise<(Inspecao & { id: string; codigo: string })[]> {
  const inicio = new Date(agora.getFullYear(), agora.getMonth(), 1);
  const listas = await Promise.all(
    extintores.filter((x) => x.ultimaInspecao && x.ultimaInspecao.toDate() >= inicio).map(async ({ codigo }) => {
      const s = await getDocsFromServer(query(collection(db, "extintores", codigo, "inspecoes"), where("data", ">=", inicio)));
      return s.docs.map((d) => ({ ...(d.data() as Inspecao), id: d.id, codigo }));
    }),
  );
  return listas.flat();
}

/** Tira o extintor da lista "Datas para revisar". `ultimoHistoricoId` é o da ficha que a pessoa viu. */
export async function marcarRevisado(
  db: Firestore, codigo: string, uid: string, ultimoHistoricoId: string | null | undefined,
): Promise<void> {
  const ref = doc(db, "extintores", codigo);
  await transacao(db, async (tx) => {
    const atual = (await tx.get(ref)).data();
    if (!atual) throw new ErroDados("nao_encontrado", `Extintor ${codigo} não encontrado.`);
    if ((atual.ultimoHistoricoId ?? null) !== (ultimoHistoricoId ?? null))
      throw new ErroDados("conflito", "As datas mudaram de novo. Confira antes de marcar.");
    tx.update(ref, { datasParaRevisar: false, atualizadoEm: serverTimestamp(), atualizadoPor: uid });
  });
}
