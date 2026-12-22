import { doc, getDoc, runTransaction, type Firestore } from "firebase/firestore";
import type { ConfigApp } from "./tipos.ts";
import { ErroDados, MAX_NOME } from "./validar.ts";

/** Inteiro zero ou maior, em número ou texto; qualquer outra coisa vale 30. */
export function lerDiasAviso(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 0 ? n : 30;
}

export async function lerConfig(db: Firestore): Promise<ConfigApp> {
  const d = (await getDoc(doc(db, "config/app"))).data();
  return {
    nomeApp: d?.nomeApp ?? null,
    logoUrl: d?.logoUrl ?? null,
    nomesEquipe: d?.nomesEquipe ?? [],
    diasAviso: lerDiasAviso(d?.diasAviso),
  };
}

type Editavel = Pick<ConfigApp, "nomesEquipe" | "diasAviso">;

/**
 * Só admin. Nomes vazios e repetidos são descartados; nomeApp e logoUrl não mudam. `visto` é a configuração
 * que serviu de base: se mudou desde então, lança "conflito" e não grava. Devolve o que foi gravado.
 */
export async function salvarConfig(db: Firestore, c: Editavel, visto: Editavel): Promise<Editavel> {
  if (!Number.isInteger(c.diasAviso) || c.diasAviso < 0)
    throw new ErroDados("invalido", "Dias de aviso deve ser um número inteiro, zero ou maior.");
  const nomesEquipe = [...new Set(c.nomesEquipe.map((n) => n.trim()).filter(Boolean))];
  if (nomesEquipe.some((n) => n.length > MAX_NOME))
    throw new ErroDados("invalido", `Cada nome vai até ${MAX_NOME} letras.`);
  const novo = { nomesEquipe, diasAviso: c.diasAviso };
  const ref = doc(db, "config/app");
  await runTransaction(db, async (tx) => {
    const d = (await tx.get(ref)).data();
    const atual = { nomesEquipe: d?.nomesEquipe ?? [], diasAviso: lerDiasAviso(d?.diasAviso) };
    const mudou = (k: keyof Editavel) =>
      JSON.stringify(atual[k]) !== JSON.stringify(visto[k]) && JSON.stringify(atual[k]) !== JSON.stringify(novo[k]);
    if (mudou("nomesEquipe") || mudou("diasAviso"))
      throw new ErroDados("conflito", "A configuração mudou enquanto você editava. Nada foi salvo, e o que você digitou continua na tela.");
    tx.set(ref, novo, { merge: true });
  });
  return novo;
}
