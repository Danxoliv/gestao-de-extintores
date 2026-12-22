import {
  addDoc, collection, deleteDoc, doc, getDocsFromServer, limit, query, runTransaction, where,
  type Firestore,
} from "firebase/firestore";
import { TIPOS_LOCAL, type Local } from "./tipos.ts";
import { ErroDados, limpar, MAX_NOME, MAX_TEXTO } from "./validar.ts";

/** Valida e deixa só os campos do documento. */
export function prepararLocal(l: Local) {
  const nome = limpar(l.nome);
  if (!nome) throw new ErroDados("invalido", "Informe o nome do local.");
  if (!Object.hasOwn(TIPOS_LOCAL, l.tipo)) throw new ErroDados("invalido", "Tipo de local inválido.");
  const dados = { nome, tipo: l.tipo, unidade: limpar(l.unidade), setor: limpar(l.setor), observacao: limpar(l.observacao) };
  if (String(nome).length > MAX_NOME || Object.values(dados).some((v) => String(v).length > MAX_TEXTO))
    throw new ErroDados("invalido", `Texto longo demais: o nome vai até ${MAX_NOME} letras, os outros campos até ${MAX_TEXTO}.`);
  return dados;
}

/** Devolve o id do novo local. */
export async function criarLocal(db: Firestore, local: Local): Promise<string> {
  return (await addDoc(collection(db, "locais"), prepararLocal(local))).id;
}

const ROTULOS = { nome: "Nome", tipo: "Tipo", unidade: "Unidade", setor: "Setor", observacao: "Observação" } as const;

/**
 * Grava todos os campos do local: envie o formulário completo. `visto` é o local como estava ao abrir o
 * formulário: se outra pessoa mudou algum campo, lança "conflito" e não grava nada.
 */
export async function editarLocal(db: Firestore, id: string, local: Local, visto: Local): Promise<void> {
  const novo = prepararLocal(local);
  const ref = doc(db, "locais", id);
  await runTransaction(db, async (tx) => {
    const atual = (await tx.get(ref)).data();
    if (!atual) throw new ErroDados("nao_encontrado", "Este local não existe mais.");
    // Igual ao que vai ser gravado não é conflito: é a repetição depois de uma resposta perdida.
    const mudados = (Object.keys(ROTULOS) as (keyof typeof ROTULOS)[]).filter(
      (c) => limpar(atual[c]) !== limpar(visto[c]) && limpar(atual[c]) !== novo[c],
    );
    if (mudados.length > 0)
      throw new ErroDados(
        "conflito",
        `Outra pessoa alterou este local (${mudados.map((c) => ROTULOS[c]).join(", ")}). Nada foi salvo, e o que você digitou continua na tela.`,
      );
    tx.update(ref, novo);
  });
}

/** Só admin. Lança "em_uso" se algum extintor estiver neste local. */
export async function excluirLocal(db: Firestore, id: string): Promise<void> {
  // shortcut: o cliente não consulta dentro de transação; um extintor posto aqui entre a consulta e a exclusão ficaria sem local. Mover para o servidor se acontecer.
  const uso = await getDocsFromServer(query(collection(db, "extintores"), where("localId", "==", id), limit(1)));
  if (!uso.empty) throw new ErroDados("em_uso", "Há extintores neste local. Troque-os de local antes de excluir.");
  await deleteDoc(doc(db, "locais", id));
}
