import {
  collection, doc, getDocFromServer, getDocsFromServer, limit, query, runTransaction, serverTimestamp,
  type DocumentData, type Firestore,
} from "firebase/firestore";
import { normalizarCodigo } from "./codigo.ts";
import { exigirLocal } from "./historico.ts";
import { CAMPOS_EXTINTOR, type CampoExtintor, type CamposExtintor, type Extintor } from "./tipos.ts";
import { ErroDados, limpar, validarCampo } from "./validar.ts";

/** Valida os campos e monta o documento de um extintor novo. */
export function novoExtintor(dados: CamposExtintor & Pick<Extintor, "codigo" | "situacaoInspecao">, uid: string) {
  const campos = Object.fromEntries(
    (Object.keys(CAMPOS_EXTINTOR) as CampoExtintor[]).map((c) => {
      const valor = limpar(dados[c]);
      validarCampo(c, valor);
      return [c, valor];
    }),
  );
  return {
    ...campos,
    codigo: dados.codigo,
    situacaoInspecao: dados.situacaoInspecao ?? null,
    datasParaRevisar: false,
    ultimoHistoricoId: null,
    criadoEm: serverTimestamp(),
    atualizadoEm: serverTimestamp(),
    atualizadoPor: uid,
  };
}

/** Cadastra e devolve o código normalizado. Lança "ja_existe" se o código já estiver em uso. */
export async function cadastrarExtintor(
  db: Firestore,
  dados: CamposExtintor & { codigo: string },
  uid: string,
): Promise<string> {
  const codigo = normalizarCodigo(dados.codigo);
  if (!codigo) throw new ErroDados("invalido", "Código inválido. Use um número, como 041.");
  const extintor = novoExtintor({ ...dados, codigo, situacaoInspecao: null }, uid);
  const ref = doc(db, "extintores", codigo);
  const jaExiste = () => new ErroDados("ja_existe", `O código ${codigo} já está cadastrado.`);
  // Resposta perdida: a transação roda de novo e encontra o próprio cadastro, ainda intocado.
  const meu = (d: DocumentData) =>
    d.atualizadoPor === uid && !d.ultimoHistoricoId && !d.ultimaInspecao &&
    (Object.keys(CAMPOS_EXTINTOR) as CampoExtintor[]).every((c) => limpar(d[c]) === limpar((extintor as DocumentData)[c]));
  try {
    await runTransaction(db, async (tx) => {
      const gravado = (await tx.get(ref)).data();
      if (gravado) {
        if (meu(gravado)) return;
        throw jaExiste();
      }
      await exigirLocal(tx, db, String(limpar(dados.localId)));
      tx.set(ref, extintor);
    });
  } catch (e) {
    // Em cadastros simultâneos, as regras podem recusar o segundo antes de a transação tentar de novo.
    if ((e as { code?: string }).code !== "permission-denied") throw e;
    const gravado = (await getDocFromServer(ref)).data();
    if (!gravado) throw e;
    if (!meu(gravado)) throw jaExiste();
  }
  return codigo;
}

/**
 * Só admin, e só para cadastro feito por engano. Com histórico, inspeção ou manutenção, lança
 * "tem_registros": o Firestore não apaga subcoleções, e recriar o código misturaria os históricos.
 * Nesse caso, mude a situação para "fora_de_uso".
 */
export async function excluirExtintor(db: Firestore, codigo: string): Promise<void> {
  const ref = doc(db, "extintores", codigo);
  const temRegistros = () =>
    new ErroDados("tem_registros", `${codigo} tem registros e não pode ser excluído. Marque como fora de uso.`);
  // shortcut: inspeção ou manutenção gravada entre esta consulta e a exclusão ficaria órfã; mover para o servidor se acontecer.
  const subs = await Promise.all(
    ["historico", "inspecoes", "manutencoes"].map((s) => getDocsFromServer(query(collection(ref, s), limit(1)))),
  );
  if (subs.some((s) => !s.empty)) throw temRegistros();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new ErroDados("nao_encontrado", `Extintor ${codigo} não encontrado.`);
    if (snap.data().ultimoHistoricoId || snap.data().ultimaInspecao) throw temRegistros();
    tx.delete(ref);
  });
}
