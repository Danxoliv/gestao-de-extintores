"use client";

import Link from "next/link";
import { useEffect } from "react";
import { nomeDoLocal } from "@/lib/formato";
import { consultaDe, filtrar, proximosPendentes, type Filtro } from "@/lib/filtro";
import type { Extintor } from "@/lib/tipos";
import { AvisoCache, useHoje, type useLocais } from "../../comum";
import { manterExtintores, useColecao } from "../../dados";

/** Depois de salvar a inspeção: quantos faltam no mês e o atalho para o próximo. Uma falha aqui não atrapalha a ficha. */
export function Proximo({ extintor, codigo, locais, filtro: daLista, diasAviso }: {
  extintor: Extintor;
  codigo: string;
  locais: ReturnType<typeof useLocais>;
  filtro: Filtro;
  diasAviso: number;
}) {
  const hoje = useHoje();
  const extintores = useColecao<Extintor>("extintores");
  useEffect(manterExtintores, []);

  // "Veículos sem extintor" não lista extintores: não vale como filtro aqui.
  const filtro = daLista.contador === "veiculos" ? { ...daLista, contador: "" } : daLista;
  const verPendentes = (de: Partial<Filtro>) =>
    de.contador && de.contador !== "inspecao_pendente" ? (
      <Link className="botao-2" href={`/${consultaDe(de)}`}>Voltar à lista filtrada</Link>
    ) : (
      <Link className="botao-2" href={`/${consultaDe({ ...de, contador: "inspecao_pendente" })}`}>Ver os pendentes</Link>
    );
  if (extintores.erro)
    return (
      <>
        <p>Não foi possível procurar o próximo pendente.</p>
        {verPendentes(filtro)}
      </>
    );

  const atual = { id: codigo, localId: extintor.localId };
  const todos = proximosPendentes(extintores.dados, atual, locais.dados, hoje);
  const { lista, ativo } = filtrar(filtro, extintores.dados, locais.dados, hoje, diasAviso);
  const doFiltro = proximosPendentes(lista, atual, locais.dados, hoje);
  const acabouFiltro = doFiltro.length === 0;
  const [proximo] = acabouFiltro ? todos : doFiltro;
  // Só o servidor confirma quantos faltam: a lista do cache pode estar incompleta.
  const confirmado = !extintores.carregando && !extintores.doCache && !locais.doCache;

  if (!proximo)
    return confirmado ? (
      <p role="status">Inspeção do mês concluída: não falta nenhum extintor em uso.</p>
    ) : (
      <>
        <p role="status">Procurando o próximo pendente... Se demorar, confira a internet.</p>
        {verPendentes(filtro)}
      </>
    );

  const local = locais.dados.find((l) => l.id === proximo.localId);
  const faltam = (n: number) => `${n === 1 ? "Falta" : "Faltam"} ${n}`;
  // Sem mais nenhum no filtro, ele não segue para o próximo.
  const segue = acabouFiltro ? {} : filtro;
  return (
    <>
      {confirmado ? (
        <p role="status">
          {!ativo ? `${faltam(todos.length)} neste mês.`
            : acabouFiltro ? `Não falta nenhum no filtro da lista. ${faltam(todos.length)} fora dele.`
            : `${faltam(doFiltro.length)} no filtro da lista.`}
        </p>
      ) : (
        <AvisoCache leitura={extintores.doCache ? extintores : locais} />
      )}
      <Link className="botao flex-col gap-0" href={`/e/${proximo.id}${consultaDe(segue)}`}>
        Próximo pendente: {proximo.id}
        <span className="font-normal">{local ? nomeDoLocal(local) : "Local excluído"}</span>
      </Link>
      {verPendentes(segue)}
    </>
  );
}
