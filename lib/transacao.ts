import { runTransaction, type Firestore, type Transaction } from "firebase/firestore";

/** Em gravações simultâneas, as regras podem recusar antes de a transação reler. Tentar de novo lê o estado atual e grava ou explica o motivo. */
export async function transacao<T>(db: Firestore, fn: (tx: Transaction) => Promise<T>, tentativas = 5): Promise<T> {
  try {
    return await runTransaction(db, fn);
  } catch (e) {
    if ((e as { code?: string }).code !== "permission-denied" || tentativas <= 1) throw e;
    return transacao(db, fn, tentativas - 1);
  }
}
