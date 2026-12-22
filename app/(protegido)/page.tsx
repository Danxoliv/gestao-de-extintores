"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { agruparPorLocal, CONTADORES, consultaDe, filtrar, lerFiltro, lerOrdem, ordenar, type Coluna, type Filtro, type Selecao } from "@/lib/filtro";
import { combina, formatarData, nomeDoLocal } from "@/lib/formato";
import { db } from "@/lib/firebase";
import { inspecoesDoMes } from "@/lib/inspecao";
import { manutencoesDe } from "@/lib/manutencao";
import { dataLocal } from "@/lib/previa";
import { doContador, statusDe, vencimento, type Status } from "@/lib/status";
import { TIPOS_EXTINTOR, type Extintor } from "@/lib/tipos";
import { AvisoCache, espera, Marcas, MensagemErro, Selo, Tela, useConfig, useEnvio, useHoje, useLocais, entreTelas } from "./comum";
import { useColecao } from "./dados";
import { Icone } from "./icone";
import { CampoNumero } from "./numero";

const SITUACOES_VENCIMENTO: Status[] = ["vencido", "vence_em_breve", "sem_data", "em_dia"];

function Inicio() {
  const router = useRouter();
  const extintores = useColecao<Extintor>("extintores");
  const locais = useLocais();
  const config = useConfig();
  const hoje = useHoje();
  const exportacao = useEnvio();
  const params = useSearchParams();
  /** Na tela, muda na hora; o endereço acompanha. */
  const [filtro, setFiltro] = useState(() => lerFiltro(params));
  /** Consultas gravadas no endereço que o roteador, mais lento, ainda não devolveu em `params`. */
  const gravadas = useRef<string[]>([]);

  const secaoLista = useRef<HTMLElement>(null);
  const tituloLista = useRef<HTMLHeadingElement>(null);
  const resultado = useRef<HTMLDivElement>(null);

  // "Buscar nº", vindo de outra tela. O # sai do endereço para o Voltar do navegador não focar de novo.
  useEffect(() => {
    if (window.location.hash !== "#numero") return;
    document.getElementById("numero")?.focus();
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  // O endereço mudou por fora (Voltar do navegador, item Início do menu): a tela mostra o que ele diz.
  useEffect(() => {
    const novo = lerFiltro(params);
    const minha = gravadas.current.lastIndexOf(consultaDe(novo));
    gravadas.current.splice(0, minha + 1);
    if (minha >= 0) return;
    gravadas.current = [];
    setFiltro(novo);
  }, [params]);

  function mudar(partes: Partial<Filtro>) {
    const novo = { ...filtro, ...partes };
    setFiltro(novo);
    gravadas.current.push(consultaDe(novo));
    window.history.replaceState(null, "", `/${consultaDe(novo)}`);
  }

  /** Vai junto no link da ficha. Os links não são pré-carregados: seria um pedido por linha a cada letra da busca. */
  const consulta = consultaDe(filtro);
  // Para o Cancelar de Novo extintor voltar a esta lista.
  useEffect(() => {
    entreTelas.consulta = consulta;
  }, [consulta]);
  const { contador, unidade, local, tipo, unidades, locaisDaUnidade, tipos, base, veiculos, lista, filtros, ativo } =
    filtrar(filtro, extintores.dados, locais.dados, hoje, config.diasAviso);
  const total = (c: Selecao) => (c === "veiculos" ? veiculos : doContador(base, c, hoje, config.diasAviso)).length;
  const listaVeiculos = veiculos.filter((l) => combina(filtro.busca, [l.nome]));

  const doServidor = !extintores.doCache && !locais.doCache;

  const exportar = () =>
    void exportacao.enviar(async () => {
      // Antes de qualquer consulta: se o módulo não carregar, nada é lido.
      const { baixarPlanilha } = await import("@/lib/exportar");
      const exportados = lista.map((x) => ({ ...x, codigo: x.id }));
      const [inspecoes, manutencoes] = await Promise.all([
        inspecoesDoMes(db!, exportados, new Date()),
        manutencoesDe(db!, exportados.map((x) => x.codigo)),
      ]);
      baixarPlanilha(exportados, locais.dados, inspecoes, manutencoes, dataLocal());
    });

  const contar = (c: Selecao, forma: string, conteudo?: React.ReactNode) => {
    const marcado = contador === c;
    return (
      <button
        type="button"
        aria-pressed={marcado}
        onClick={(e) => {
          flushSync(() => mudar({ contador: marcado ? "" : c }));
          // Pelo teclado (detail 0) não rola: o foco continua no contador e sairia da tela.
          if (marcado || !e.detail) return;
          const linha = [...resultado.current!.querySelectorAll<HTMLElement>("tbody a, li")].find((l) => l.offsetParent) ?? resultado.current!;
          // 100: a barra de baixo do celular.
          if (linha.getBoundingClientRect().bottom < window.innerHeight - 100) return;
          const semMovimento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          secaoLista.current!.scrollIntoView({ behavior: semMovimento ? "auto" : "smooth" });
        }}
        className={`cartao contador ${forma}`}
      >
        <span><Icone nome={c} />{c === "inspecao_pendente" ? "Inspeção do mês" : CONTADORES[c]}</span>
        {conteudo ?? <b>{total(c)}</b>}
      </button>
    );
  };
  // As quatro situações não se sobrepõem: somadas, dão todos os que estão em uso.
  const emUso = SITUACOES_VENCIMENTO.reduce((soma, s) => soma + total(s), 0);
  const pendentes = total("inspecao_pendente");
  const foraDeUso = base.length - emUso;

  const quantos = contador === "veiculos" ? listaVeiculos.length : lista.length;
  const tituloDaLista = `${contador ? CONTADORES[contador] : "Extintores"} (${quantos})`;
  const etiquetas: [string, Partial<Filtro>][] = [];
  if (contador) etiquetas.push([CONTADORES[contador], { contador: "" }]);
  // Com o local que vale: um de outra unidade, ignorado, voltaria a valer.
  if (unidade) etiquetas.push([`Unidade: ${unidade}`, { unidade: "", local }]);
  if (local) etiquetas.push([`Local: ${locais.nomes.get(local)}`, { local: "" }]);
  if (tipo) etiquetas.push([`Tipo: ${TIPOS_EXTINTOR[tipo as keyof typeof TIPOS_EXTINTOR]}`, { tipo: "" }]);
  if (filtro.busca) etiquetas.push([`Busca: ${filtro.busca}`, { busca: "" }]);
  const tirar = (partes: Partial<Filtro>) => {
    mudar(partes);
    // O botão tocado some: o foco não pode se perder com ele.
    tituloLista.current!.focus({ preventScroll: true });
  };

  const semNada = contador !== "veiculos" && lista.length === 0 && extintores.dados.length > 0;
  // A ordem da tabela não é filtro: fica.
  const limpar = (
    <button type="button" className="min-h-11 px-2 font-semibold underline underline-offset-3" onClick={() => tirar({ ...lerFiltro(new URLSearchParams()), ordem: filtro.ordem })}>Limpar filtros</button>
  );

  const linha = (x: (typeof lista)[number]) => {
    const local = locais.dados.find((l) => l.id === x.localId);
    const { data, hidrostatico } = vencimento(x);
    return {
      x,
      tipo: TIPOS_EXTINTOR[x.tipo] ?? x.tipo,
      local: local ? nomeDoLocal(local) : "Local excluído",
      // Sem recarga, mas com teste hidrostático: as duas informações aparecem.
      quando: [
        (!hidrostatico || !x.proximaRecarga) && `Próxima recarga: ${formatarData(x.proximaRecarga)}`,
        hidrostatico && `Teste hidrostático: ${formatarData(data)}`,
      ].filter(Boolean).join(" · "),
      /** Na tabela o cabeçalho já diz o que é a data: só o teste hidrostático leva rótulo. */
      naTabela: !hidrostatico && (x.proximaRecarga ? formatarData(x.proximaRecarga) : "Sem data"),
      selo: (
        <span className="flex flex-wrap gap-1.5">
          <Selo tipo={x.situacao === "fora_de_uso" ? "fora" : statusDe(x, hoje, config.diasAviso)} />
          {x.situacao !== "fora_de_uso" && x.situacaoInspecao === "atencao" && <Selo tipo="atencao" />}
        </span>
      ),
      marcas: <Marcas extintor={x} hoje={hoje} />,
    };
  };
  const agrupada = contador === "inspecao_pendente";
  const ordem = lerOrdem(filtro.ordem);
  // Só a tela muda de ordem: a planilha e o próximo pendente continuam com a lista por vencimento.
  const ordenada = ordenar(lista, filtro.ordem, locais.dados, hoje, config.diasAviso);
  const colunas: [Coluna, string][] = [["codigo", "Código"], ["tipo", "Tipo"], ["local", "Local"], ["data", "Próxima data"], ["situacao", "Situação"]];
  const grupos = (agrupada ? agruparPorLocal(ordenada, locais.dados) : [{ id: "", titulo: "", itens: ordenada }])
    .map((g) => ({ ...g, titulo: g.titulo && `${g.titulo}, ${g.itens.length}`, itens: g.itens.map(linha) }));

  return (
    <Tela titulo="Controle de Extintores" voltar={false} larga lado={<CampoNumero consulta={consulta} />}>
      {espera(extintores, locais, config) ?? (
        <>
          <AvisoCache leitura={[extintores, locais, config].find((l) => l.doCache) ?? extintores} />

          <div role="group" aria-label="Filtrar por situação" className="blocos">
            {/* Vem primeiro: é o objetivo do mês. No computador, Vencidos continua à esquerda. */}
            {contar("inspecao_pendente", "larga", (
              <>
                <span><b>{emUso - pendentes}</b> de {emUso} inspecionados</span>
                <span className="barra" aria-hidden="true">
                  {emUso > pendentes && <i data-tipo="feita" style={{ flex: emUso - pendentes }} />}
                  {pendentes > 0 && <i data-tipo="falta" style={{ flex: pendentes }} />}
                </span>
                <span>
                  {pendentes > 0 ? `${pendentes === 1 ? "Falta" : "Faltam"} ${pendentes}`
                    : !doServidor ? "Aguardando o servidor"
                    : emUso === 0 ? "Nenhum extintor em uso"
                    : <><Icone nome="em_dia" />{filtros > 0 ? "Concluída neste filtro" : "Concluída"}</>}
                </span>
              </>
            ))}
            {/* O vermelho cheio só aparece quando há vencidos. */}
            {contar("vencido", `destaque ${total("vencido") ? "vermelho" : ""}`)}
            {contar("vence_em_breve", "meia")}
            {contar("em_dia", "meia")}
            {contar("sem_data", "pequeno")}
            {contar("atencao", "pequeno")}
            {contar("datas_alteradas", "pequeno")}
            {contar("veiculos", "pequeno")}
          </div>
          {foraDeUso > 0 && <p className="text-suave">Fora de uso não entra na conta: {foraDeUso}.</p>}

          <section ref={secaoLista} aria-label="Extintores" className="cartao flex flex-col gap-4">
            <h2 ref={tituloLista} tabIndex={-1} className="text-lg font-semibold">{tituloDaLista}</h2>
            <label>
              Buscar por código, patrimônio, local ou veículo
              <input className="campo" type="search" value={filtro.busca} onChange={(e) => mudar({ busca: e.target.value })} />
            </label>

            <details className="sanfona">
              <summary>
                Filtros{filtros > 0 && ` (${filtros} ${filtros === 1 ? "ativo" : "ativos"})`}
                <Icone nome="seta" />
              </summary>
              <div className="grid gap-2.5 md:grid-cols-3">
                <label className="min-w-0">
                  Unidade
                  <select className="campo" value={unidade} onChange={(e) => mudar({ unidade: e.target.value })}>
                    <option value="">Todas</option>
                    {unidades.map((u) => <option key={u}>{u}</option>)}
                  </select>
                </label>
                <label className="min-w-0">
                  Local ou veículo
                  <select className="campo" value={local} onChange={(e) => mudar({ local: e.target.value })}>
                    <option value="">Todos</option>
                    {locaisDaUnidade.map((l) => (
                      <option key={l.id} value={l.id}>{!unidade && l.unidade ? `${l.nome} (${l.unidade})` : l.nome}</option>
                    ))}
                  </select>
                </label>
                <label className="min-w-0">
                  Tipo
                  <select className="campo" value={tipo} onChange={(e) => mudar({ tipo: e.target.value })}>
                    <option value="">Todos</option>
                    {tipos.map(([t, nome]) => <option key={t} value={t}>{nome}</option>)}
                  </select>
                </label>
              </div>
            </details>

            {ativo && (
              <div role="group" aria-label="Filtros ativos" className="flex flex-wrap gap-2">
                {etiquetas.map(([texto, partes]) => (
                  <button key={texto} type="button" className="botao-2 min-h-11 min-w-0 px-3.5 py-1.5" onClick={() => tirar(partes)}>
                    <span className="sr-only">Tirar filtro </span>
                    <span className="min-w-0">{texto}</span>
                    <Icone nome="fechar" />
                  </button>
                ))}
                {/* Sem nenhum resultado, ele fica junto da mensagem, lá embaixo. */}
                {!semNada && limpar}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status">
                {contador === "veiculos"
                  ? <><strong>{quantos}</strong> de {locais.dados.filter((l) => l.tipo === "veiculo").length} veículos</>
                  : <><strong>{quantos}</strong> de {extintores.dados.length} extintores</>}
              </p>
              {contador !== "veiculos" && (
                <div className="flex flex-col items-start gap-1 sm:items-end">
                  <button type="button" className="botao-2" disabled={!doServidor || exportacao.enviando || lista.length === 0} aria-describedby={lista.length === 0 ? "sem-exportar" : undefined} onClick={exportar}>
                    <Icone nome="exportar" />
                    {exportacao.enviando ? "Exportando..." : "Exportar Excel"}
                  </button>
                  {lista.length === 0 && <p id="sem-exportar" className="text-sm text-suave">Não há extintores na lista para exportar.</p>}
                </div>
              )}
            </div>

            <div ref={resultado} className="flex flex-col gap-4">
              {contador === "veiculos" ? (
                <>
                  {tipo && <p>O filtro de tipo não se aplica a veículos sem extintor.</p>}
                  <ul className="flex flex-col gap-2">
                    {listaVeiculos.map((l) => (
                      <li key={l.id} className="bloco flex flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0">
                          <strong>{l.nome}</strong>
                          {[l.unidade, l.setor].filter(Boolean).map((t) => ` · ${t}`)}
                        </span>
                        <Link className="botao-2" href={`/extintores/novo?local=${encodeURIComponent(l.id)}`} prefetch={false}>
                          Cadastrar extintor aqui<span className="sr-only">: {l.nome}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  {exportacao.enviando && <p role="status">Gerando a planilha com os {lista.length} extintores da tela...</p>}
                  {!!exportacao.erro && (
                    <>
                      <p role="alert" className="font-semibold text-erro">⚠ A planilha não foi gerada.</p>
                      <MensagemErro erro={exportacao.erro} />
                    </>
                  )}
                  {lista.length === 0 ? (
                    <div className="flex flex-wrap items-center gap-x-2">
                      <p>{extintores.dados.length === 0 ? "Nenhum extintor cadastrado." : "Nenhum extintor encontrado."}</p>
                      {semNada && ativo && limpar}
                    </div>
                  ) : (
                    <>
                      <table className="hidden w-full border-separate border-spacing-0 md:table">
                        <caption className="sr-only">{tituloDaLista}</caption>
                        <thead>
                          <tr>
                            {colunas.filter(([c]) => !agrupada || c !== "local").map(([c, texto]) => {
                              const ativa = ordem.coluna === c;
                              return (
                                <th
                                  key={c}
                                  scope="col"
                                  aria-sort={ativa ? (ordem.desc ? "descending" : "ascending") : undefined}
                                  className={`bg-cartao-2 px-1 text-left text-sm first:rounded-l-p last:rounded-r-p ${ativa ? "" : "text-suave"}`}
                                >
                                  <button
                                    type="button"
                                    className="flex min-h-11 w-full cursor-pointer items-center gap-1 rounded-p px-2 text-left font-semibold hover:underline"
                                    onClick={() => mudar({ ordem: ativa && !ordem.desc ? `-${c}` : c })}
                                  >
                                    {texto}
                                    <Icone nome={!ativa ? "ordenar" : ordem.desc ? "desce" : "sobe"} />
                                  </button>
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        {grupos.map((g) => (
                          <tbody key={g.id} className="tabular-nums [&_td]:border-b [&_td]:border-linha [&_td]:px-3 [&_td]:py-2">
                            {g.titulo && <tr><th scope="rowgroup" colSpan={4} className="px-3 pt-6 pb-1.5 text-left font-bold">{g.titulo}</th></tr>}
                            {g.itens.map(({ x, tipo, local, quando, naTabela, selo, marcas }) => (
                              // A linha inteira abre a ficha com o mouse; teclado e leitor de tela usam o link do código.
                              <tr
                                key={x.id}
                                className="cursor-pointer hover:bg-cartao-2"
                                onClick={(e) => {
                                  // Selecionar texto para copiar não abre a ficha.
                                  if (!(e.target as Element).closest("a") && !window.getSelection()?.toString()) router.push(`/e/${x.id}${consulta}`);
                                }}
                              >
                                <td className="whitespace-nowrap">
                                  <Link className="inline-flex min-h-13 items-center text-[17px] font-bold hover:underline" href={`/e/${x.id}${consulta}`} prefetch={false}>{x.id}</Link>
                                </td>
                                <td>{tipo}</td>
                                {!agrupada && <td className="wrap-anywhere">{local}</td>}
                                <td>{naTabela || quando}</td>
                                <td><div className="flex flex-col items-start gap-1.5">{selo}{marcas}</div></td>
                              </tr>
                            ))}
                          </tbody>
                        ))}
                      </table>
                      <div className="flex flex-col gap-5 md:hidden">
                        {grupos.map((g) => (
                          <div key={g.id} className="flex flex-col gap-2">
                            {g.titulo && <h3 className="font-bold">{g.titulo}</h3>}
                            <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 wrap-anywhere">
                              {g.itens.map(({ x, tipo, local, quando, selo, marcas }) => (
                                <li key={x.id}>
                                  <Link href={`/e/${x.id}${consulta}`} prefetch={false} className="bloco grid gap-1.5 tabular-nums">
                                    <span className="flex flex-wrap items-center justify-between gap-2">
                                      <strong className="text-[17px] whitespace-nowrap">{x.id}</strong>
                                      {selo}
                                    </span>
                                    <span>{agrupada ? tipo : `${tipo} · ${local}`}</span>
                                    <span className="font-semibold">{quando}</span>
                                    {marcas}
                                  </Link>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </section>
        </>
      )}
    </Tela>
  );
}

export default function Pagina() {
  return (
    <Suspense>
      <Inicio />
    </Suspense>
  );
}
