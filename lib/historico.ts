import {
  collection, doc, getDocsFromServer, orderBy, query, serverTimestamp, where,
  type FieldValue, type Firestore, type Transaction,
} from "firebase/firestore";
import {
  CAMPOS_EXTINTOR,
  type Alteracao, type CampoExtintor, type CamposExtintor, type Historico, type Origem, type SituacaoInspecao,
} from "./tipos.ts";
import { transacao } from "./transacao.ts";
import { ErroDados, limpar, validarCampo } from "./validar.ts";

export type PedidoAlteracao = {
  codigo: string;
  /** Valores que a pessoa viu na tela. Pode ser a ficha inteira. */
  visto: Partial<CamposExtintor>;
  /** Valores desejados. Os iguais aos vistos são ignorados. */
  novo: Partial<CamposExtintor>;
  /** Nome escolhido na lista da equipe. */
  alteradoPor: string;
  uid: string;
  origem?: Origem;
  /** Campos que precisam continuar como em `visto` mesmo que não mudem. */
  conferir?: CampoExtintor[];
  /** Na manutenção, o histórico usa o mesmo id dela: as regras exigem. */
  historicoId?: string;
  /** Campos da inspeção: vão na mesma gravação, sem conferência nem histórico. */
  inspecao?: {
    ultimaInspecao: FieldValue;
    situacaoInspecao: SituacaoInspecao;
    ultimaInspecaoId: string;
    datasParaRevisar?: true;
  };
};

/** Campos de `novo` com valor diferente do visto. */
export function camposMudados(visto: Partial<CamposExtintor>, novo: Partial<CamposExtintor>): CampoExtintor[] {
  return (Object.keys(novo) as CampoExtintor[]).filter((c) => limpar(novo[c]) !== limpar(visto[c]));
}

/** Lança "nao_encontrado" se o local não existir. Em transação, também protege contra a exclusão dele. */
export async function exigirLocal(tx: Transaction, db: Firestore, localId: string) {
  if (!(await tx.get(doc(db, "locais", localId))).exists())
    throw new ErroDados("nao_encontrado", "Este local não existe mais. Escolha outro.");
}

/**
 * Parte de alterarExtintor que roda dentro de uma transação já aberta. Use para gravar
 * também a inspeção ou a manutenção: chame antes de qualquer gravação, pois ela faz leituras.
 */
export async function alterarNaTransacao(tx: Transaction, db: Firestore, p: PedidoAlteracao): Promise<string | null> {
  const alteradoPor = p.alteradoPor.trim();
  if (!alteradoPor) throw new ErroDados("invalido", "Escolha quem está fazendo a alteração.");

  const mudados = camposMudados(p.visto, p.novo);
  for (const c of mudados) validarCampo(c, limpar(p.novo[c]));

  const ref = doc(db, "extintores", p.codigo);
  const snap = await tx.get(ref);
  if (!snap.exists()) throw new ErroDados("nao_encontrado", `Extintor ${p.codigo} não encontrado.`);
  const atual = snap.data() as CamposExtintor & { ultimoHistoricoId?: string | null };
  // Resposta perdida: a transação roda de novo e esta alteração já está gravada.
  if (p.historicoId && atual.ultimoHistoricoId === p.historicoId) return p.historicoId;
  if ((p.inspecao || p.origem === "manutencao") && atual.situacao === "fora_de_uso")
    throw new ErroDados("invalido", `${p.codigo} está fora de uso. Nada foi gravado.`);

  // A descrição só faz sentido junto do local: se um muda, o outro também precisa ser o que a pessoa viu.
  const conferir = new Set([...mudados, ...(p.conferir ?? [])]);
  if (conferir.has("localId") || conferir.has("localDescricao"))
    for (const c of ["localId", "localDescricao"] as const) if (c in p.visto) conferir.add(c);

  const divergentes = [...conferir].filter((c) => limpar(atual[c]) !== limpar(p.visto[c]));
  if (divergentes.length > 0) {
    throw new ErroDados(
      "conflito",
      `Outra pessoa já alterou: ${divergentes.map((c) => CAMPOS_EXTINTOR[c]).join(", ")}. Nada foi gravado.`,
      Object.fromEntries([...conferir].map((c) => [c, limpar(atual[c])])),
    );
  }
  if (mudados.length === 0 && !p.inspecao) return null;
  if (mudados.includes("localId")) await exigirLocal(tx, db, String(limpar(p.novo.localId)));

  const comum = { ...p.inspecao, atualizadoEm: serverTimestamp(), atualizadoPor: p.uid };
  if (mudados.length === 0) {
    tx.update(ref, comum);
    return null;
  }
  const alteracoes: Alteracao[] = mudados.map((campo) => ({
    campo, valorAntigo: limpar(atual[campo]), valorNovo: limpar(p.novo[campo]),
  }));
  const hist = p.historicoId ? doc(ref, "historico", p.historicoId) : doc(collection(ref, "historico"));
  tx.update(ref, {
    ...Object.fromEntries(alteracoes.map((a) => [a.campo, a.valorNovo])),
    ...comum,
    ultimoHistoricoId: hist.id,
  });
  tx.set(hist, { data: serverTimestamp(), uid: p.uid, alteradoPor, origem: p.origem ?? "edicao", alteracoes });
  return hist.id;
}

/**
 * Única forma de editar, trocar de local ou desfazer. Grava extintor e histórico juntos.
 * Devolve o id do histórico, ou null se nada mudou. Se um campo alterado já não tiver o
 * valor visto, lança ErroDados "conflito" e não grava nada.
 */
export function alterarExtintor(db: Firestore, pedido: PedidoAlteracao): Promise<string | null> {
  // O id nasce fora da transação: é o mesmo quando ela roda de novo.
  const historicoId = pedido.historicoId ?? doc(collection(db, "extintores", pedido.codigo, "historico")).id;
  return transacao(db, (tx) => alterarNaTransacao(tx, db, { ...pedido, historicoId }));
}

/**
 * Grava os valores antigos do item como nova alteração. Se algum valor já não for o do item,
 * lança "conflito" com os valores de agora em `erro.atuais`. Para desfazer mesmo assim, mostre
 * esses valores, peça confirmação e chame de novo com `forcarSobre: erro.atuais`: se algo mudar
 * depois da confirmação, dá conflito outra vez.
 *
 * Item que mexe só no local ou só na descrição: também dá conflito se o outro dos dois não for o
 * que está na tela, ou se mudou depois do item. Senão a descrição iria parar em outro local.
 */
export async function desfazer(
  db: Firestore,
  p: {
    codigo: string;
    item: Pick<Historico, "alteracoes" | "data">;
    /** Ficha como está na tela. */
    tela: Partial<CamposExtintor>;
    alteradoPor: string;
    uid: string;
    forcarSobre?: Partial<CamposExtintor>;
  },
): Promise<string | null> {
  const valores = (qual: "valorAntigo" | "valorNovo"): Partial<CamposExtintor> =>
    Object.fromEntries(p.item.alteracoes.map((a) => [a.campo, a[qual]]));
  let visto = p.forcarSobre ?? valores("valorNovo");
  let mudouDepois = false;
  const tocados = (["localId", "localDescricao"] as const).filter((c) => c in valores("valorNovo"));
  if (!p.forcarSobre && tocados.length === 1) {
    const outro = tocados[0] === "localId" ? "localDescricao" : "localId";
    // O valor do outro campo na época do item é o "antigo" da primeira mudança posterior.
    const depois = p.item.data
      ? await getDocsFromServer(query(
          collection(db, "extintores", p.codigo, "historico"), where("data", ">", p.item.data), orderBy("data"),
        ))
      : null;
    const primeira = depois?.docs.flatMap((d) => (d.data() as Historico).alteracoes).find((a) => a.campo === outro);
    const naTela = limpar(p.tela[outro]);
    mudouDepois = !!primeira && primeira.valorAntigo !== naTela;
    visto = { ...visto, [outro]: mudouDepois ? primeira!.valorAntigo : naTela };
  }
  try {
    return await alterarExtintor(db, {
      codigo: p.codigo, visto, novo: valores("valorAntigo"), alteradoPor: p.alteradoPor, uid: p.uid,
    });
  } catch (e) {
    if (mudouDepois && e instanceof ErroDados && e.motivo === "conflito")
      throw new ErroDados("conflito", "O local ou a descrição mudou depois deste registro. Confira antes de desfazer. Nada foi gravado.", e.atuais);
    throw e;
  }
}
