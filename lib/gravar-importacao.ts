import { doc, getDocFromServer, runTransaction, type DocumentReference, type Firestore, type Transaction } from "firebase/firestore";
import { novoExtintor } from "./extintores.ts";
import { mensagemErro } from "./formato.ts";
import type { PlanoImportacao } from "./importar.ts";
import { prepararLocal } from "./locais.ts";

/** `pulados` já existiam e não foram alterados. */
export type Contagem = { criados: number; pulados: number; falhas: { linha: number; nome: string; motivo: string }[] };
export type ResultadoImportacao = { locais: Contagem; extintores: Contagem };

// Tentar os itens um a um não ajudaria: sem conexão ou cota esgotada.
const PARAR = ["unavailable", "deadline-exceeded", "resource-exhausted"];

/**
 * Grava os locais e depois os extintores. Não lança: o que falhou vem no resultado. Pode ser repetida:
 * completa o que faltou, sem duplicar nem sobrescrever o que já existe.
 */
export async function gravarImportacao(
  db: Firestore,
  plano: Pick<PlanoImportacao, "locais" | "extintores">,
  uid: string,
  onProgresso: (feitos: number, total: number) => void = () => {},
): Promise<ResultadoImportacao> {
  const total = plano.locais.length + plano.extintores.length;
  let feitos = 0;
  let parou: unknown;

  const existe = async (ref: DocumentReference) => {
    try {
      return (await getDocFromServer(ref)).exists();
    } catch {
      return null;
    }
  };

  /** `gravar` devolve quantos criou. Se o lote falhar, tenta um a um, para um item não derrubar os outros. */
  async function gravarLotes<T extends { linha: number }>(
    itens: T[],
    tamanho: number,
    alvo: (i: T) => { ref: DocumentReference; nome: string },
    gravar: (tx: Transaction, lote: T[]) => Promise<number>,
    explicar: (i: T, erro: unknown) => Promise<string>,
  ): Promise<Contagem> {
    const r: Contagem = { criados: 0, pulados: 0, falhas: [] };
    const falhar = (i: T, motivo: string) => r.falhas.push({ linha: i.linha, nome: alvo(i).nome, motivo });

    async function tentar(lote: T[]): Promise<void> {
      if (!parou) {
        try {
          const criados = await runTransaction(db, (tx) => gravar(tx, lote));
          r.criados += criados;
          r.pulados += lote.length - criados;
          return;
        } catch (e) {
          if (PARAR.includes((e as { code?: string }).code ?? "")) parou = e;
          else if (lote.length > 1) {
            for (const i of lote) await tentar([i]);
            return;
          } else {
            if (await existe(alvo(lote[0]).ref)) r.pulados++;
            else falhar(lote[0], await explicar(lote[0], e));
            return;
          }
        }
      }
      for (const i of lote) falhar(i, mensagemErro(parou));
    }

    for (let n = 0; n < itens.length; n += tamanho) {
      const lote = itens.slice(n, n + tamanho);
      await tentar(lote);
      onProgresso((feitos += lote.length), total);
    }
    return r;
  }

  const refLocal = (id: string) => doc(db, "locais", id);
  const locais = await gravarLotes(
    plano.locais,
    20,
    (l) => ({ ref: refLocal(l.id), nome: l.nome }),
    // As regras deixam sobrescrever locais, então é preciso ler antes.
    async (tx, lote) => {
      const lidos = await Promise.all(lote.map((l) => tx.get(refLocal(l.id))));
      const novos = lote.filter((_, i) => !lidos[i].exists());
      for (const l of novos) tx.set(refLocal(l.id), prepararLocal(l));
      return novos.length;
    },
    async (_, e) => mensagemErro(e),
  );

  const refExtintor = (codigo: string) => doc(db, "extintores", codigo);
  const extintores = await gravarLotes(
    plano.extintores,
    10,
    (e) => ({ ref: refExtintor(e.codigo), nome: e.codigo }),
    // Sem leitura: sobre um extintor existente isto seria uma alteração sem histórico, que as regras recusam.
    async (tx, lote) => {
      for (const e of lote) tx.set(refExtintor(e.codigo), novoExtintor(e, uid));
      return lote.length;
    },
    async (e, erro) =>
      (await existe(refLocal(e.localId))) === false ? "O local deste extintor não foi gravado ou não existe mais." : mensagemErro(erro),
  );
  return { locais, extintores };
}
