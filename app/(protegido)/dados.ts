"use client";

import { collection, doc, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { useEffect, useState } from "react";
import { db } from "@/lib/firebase";
import { mensagemErro } from "@/lib/formato";

export type Leitura<T> = {
  carregando: boolean;
  erro: string;
  /** true: veio do cache, o servidor ainda não confirmou (sem internet, por exemplo). */
  doCache: boolean;
  dados: T;
};

type Estado<T> = Leitura<T> & { chave: string };

// O layout protegido só mostra as páginas quando db existe.
function useEscuta<T>(chave: string, inicial: T, escutar: (ok: (dados: T, vazio: boolean, doCache: boolean) => void, falha: (e: unknown) => void) => () => void, maximo?: number): Leitura<T> {
  const [estado, setEstado] = useState<Estado<T>>({ chave, carregando: true, erro: "", doCache: true, dados: inicial });

  useEffect(
    () =>
      escutar(
        // Vazio vindo só do cache não prova que não existe: continua carregando.
        (dados, vazio, doCache) => setEstado({ chave, carregando: vazio && doCache, erro: "", doCache, dados }),
        (e) => setEstado({ chave, carregando: false, erro: mensagemErro(e), doCache: true, dados: inicial }),
      ),
    // escutar e inicial dependem só da chave e do máximo. Mudar o máximo mantém os dados na tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chave, maximo],
  );

  return estado.chave === chave ? estado : { carregando: true, erro: "", doCache: true, dados: inicial };
}

/** dados null com carregando false: o documento não existe. */
export function useDocumento<T>(caminho: string): Leitura<T | null> {
  return useEscuta<T | null>(caminho, null, (ok, falha) =>
    onSnapshot(
      doc(db!, caminho),
      { includeMetadataChanges: true },
      (s) => ok((s.data() as T | undefined) ?? null, !s.exists(), s.metadata.fromCache),
      falha,
    ),
  );
}

let extintoresMantidos = false;

/**
 * Mantém a lista de extintores aberta até sair da conta. Sem isto, cada ficha que procura o próximo pendente leria a
 * coleção inteira de novo; assim, depois da primeira vez, só se lê o que mudou.
 */
export function manterExtintores() {
  if (extintoresMantidos) return;
  extintoresMantidos = true;
  // Sair da conta encerra a escuta com erro.
  onSnapshot(collection(db!, "extintores"), () => {}, () => {
    extintoresMantidos = false;
  });
}

const NENHUM: never[] = [];

export function useColecao<T>(caminho: string, maisRecentesPor?: string, maximo?: number): Leitura<(T & { id: string })[]> {
  return useEscuta<(T & { id: string })[]>(caminho, NENHUM, (ok, falha) => {
    const ref = collection(db!, caminho);
    return onSnapshot(
      maisRecentesPor ? query(ref, orderBy(maisRecentesPor, "desc"), ...(maximo ? [limit(maximo)] : [])) : ref,
      { includeMetadataChanges: true },
      (s) => ok(s.docs.map((d) => ({ ...(d.data() as T), id: d.id })), s.empty, s.metadata.fromCache),
      falha,
    );
  }, maximo);
}
