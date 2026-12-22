"use client";

import { useSearchParams } from "next/navigation";
import { memo, Suspense, useState } from "react";
import { normalizarCodigo } from "@/lib/codigo";
import { caminhoQr, emFolhas, POR_FOLHA } from "@/lib/etiquetas";
import { combina } from "@/lib/formato";
import type { Extintor } from "@/lib/tipos";
import { AvisoCache, espera, Tela, useLocais } from "../comum";
import { useColecao } from "../dados";
import { Icone } from "../icone";

/** Só o QR e o código: a etiqueta é do cilindro, que pode mudar de lugar. */
const Etiqueta = memo(function Etiqueta({ codigo }: { codigo: string }) {
  const { lado, d } = caminhoQr(codigo);
  return (
    <div className="etiqueta">
      <svg viewBox={`0 0 ${lado} ${lado}`} shapeRendering="crispEdges" role="img" aria-label={`QR Code ${codigo}`}>
        <rect width={lado} height={lado} fill="#fff" />
        <path d={d} fill="#000" />
      </svg>
      <strong>{codigo}</strong>
    </div>
  );
});

function Etiquetas() {
  const extintores = useColecao<Extintor>("extintores");
  const locais = useLocais();
  const inicial = normalizarCodigo(useSearchParams().get("codigo") ?? "");
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(() => new Set(inicial ? [inicial] : []));
  const [busca, setBusca] = useState("");
  const [filtroUnidade, setUnidade] = useState("");

  const unidades = [...new Set(locais.dados.flatMap((l) => l.unidade || []))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const unidade = unidades.includes(filtroUnidade) ? filtroUnidade : "";
  const unidadeDe = new Map(locais.dados.map((l) => [l.id, l.unidade]));
  // Ordem numérica: EXT-1000 vem depois de EXT-999.
  const todos = [...extintores.dados].sort((a, b) => a.id.localeCompare(b.id, "pt-BR", { numeric: true }));
  const lista = todos.filter(
    (x) =>
      (!unidade || unidadeDe.get(x.localId) === unidade) &&
      combina(busca, [x.id, x.patrimonio, locais.nomes.get(x.localId)]),
  );
  // Só o que ainda existe: um extintor excluído sai da seleção.
  const selecionados = todos.filter((x) => marcados.has(x.id)).map((x) => x.id);
  const folhas = emFolhas(selecionados);

  function alternar(id: string) {
    const novo = new Set(marcados);
    if (!novo.delete(id)) novo.add(id);
    setMarcados(novo);
  }

  const aguardando = espera(extintores, locais);

  return (
    <>
      <div className="print:hidden">
        <Tela titulo="Etiquetas">
          {aguardando ?? (
            <>
              <AvisoCache leitura={[extintores, locais].find((l) => l.doCache) ?? extintores} />
              <div className="cartao flex flex-col gap-3">
                <p>
                  Na janela de impressão, escolha papel A4 e escala 100% (&quot;Tamanho real&quot;). Proteja as etiquetas
                  com plastificação ou use adesivo à prova d&apos;água.
                </p>
                <p role="status" className="font-semibold">
                  {selecionados.length} {selecionados.length === 1 ? "selecionado" : "selecionados"} · {folhas.length}{" "}
                  {folhas.length === 1 ? "folha A4" : "folhas A4"} ({POR_FOLHA} por folha)
                </p>
                <button type="button" className="botao" disabled={selecionados.length === 0} onClick={() => window.print()}>
                  Imprimir
                </button>
              </div>
              {selecionados.length > 0 && (
                <details className="sanfona bg-cartao">
                  <summary>Prévia (primeiras 3 etiquetas)<Icone nome="seta" /></summary>
                  <div className="flex flex-wrap gap-2">
                    {selecionados.slice(0, 3).map((c) => <Etiqueta key={c} codigo={c} />)}
                  </div>
                </details>
              )}

              <div className="cartao flex flex-col gap-3">
                <label>
                  Unidade
                  <select className="campo" value={unidade} onChange={(e) => setUnidade(e.target.value)}>
                    <option value="">Todas</option>
                    {unidades.map((u) => <option key={u}>{u}</option>)}
                  </select>
                </label>
                <label>
                  Buscar por código, patrimônio, local ou veículo
                  <input className="campo" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="botao-2"
                    onClick={() =>
                      setMarcados(new Set([...marcados, ...lista.filter((x) => x.situacao !== "fora_de_uso").map((x) => x.id)]))
                    }
                  >
                    Selecionar todos os mostrados
                  </button>
                  <button type="button" className="botao-2" disabled={marcados.size === 0} onClick={() => setMarcados(new Set())}>
                    Limpar seleção
                  </button>
                </div>
              </div>

              <p>{lista.length} de {todos.length} mostrados</p>
              {lista.length === 0 && <p>{todos.length === 0 ? "Nenhum extintor cadastrado." : "Nenhum extintor encontrado."}</p>}
              <ul className="flex flex-col gap-2">
                {lista.map((x) => (
                  <li key={x.id}>
                    <label className="cartao flex min-h-11 items-center gap-3 rounded-m p-3.5">
                      <input
                        type="checkbox"
                        className="size-6 shrink-0"
                        checked={marcados.has(x.id)}
                        onChange={() => alternar(x.id)}
                      />
                      <span className="min-w-0">
                        <strong>{x.id}</strong> · {locais.nomes.get(x.localId) ?? "Local excluído"}
                        {unidadeDe.get(x.localId) && ` · ${unidadeDe.get(x.localId)}`}
                        {x.situacao === "fora_de_uso" && <strong> · Fora de uso</strong>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Tela>
      </div>

      {/* Fora da Tela: a largura máxima dela cortaria a folha. */}
      <div className="hidden print:block">
        {folhas.map((folha) => (
          <div key={folha[0]} className="folha">
            {folha.map((c) => <Etiqueta key={c} codigo={c} />)}
          </div>
        ))}
      </div>
    </>
  );
}

export default function Pagina() {
  return (
    <Suspense>
      <Etiquetas />
    </Suspense>
  );
}
