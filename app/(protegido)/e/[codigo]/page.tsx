"use client";

import type { Timestamp } from "firebase/firestore";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { use, useEffect, useState } from "react";
import { normalizarCodigo } from "@/lib/codigo";
import { excluirExtintor } from "@/lib/extintores";
import { auth, db } from "@/lib/firebase";
import { consultaDe, lerFiltro, type Filtro } from "@/lib/filtro";
import { formatarData, mostrarValor, nomeDoLocal } from "@/lib/formato";
import { marcarRevisado, rotuloItem } from "@/lib/inspecao";
import { dataLocal } from "@/lib/previa";
import { inspecaoPendente, statusDe, testeSemData, vencimento } from "@/lib/status";
import {
  CAMPOS_EXTINTOR, ITENS_CHECKLIST, ORIGENS, RESPOSTAS, ROTULOS_INSPECAO, TIPOS_EXTINTOR, TIPOS_LOCAL, TIPOS_MANUTENCAO,
  type CampoExtintor, type Extintor, type Historico, type Inspecao, type ItemChecklist, type Manutencao as RegistroManutencao,
} from "@/lib/tipos";
import { AvisoCache, espera, Marcas, MensagemErro, Selo, Tela, useConfig, useEnvio, useHoje, useLocais, useMontado, entreTelas } from "../../comum";
import { useColecao, useDocumento } from "../../dados";
import { Icone, type NomeIcone } from "../../icone";
import { CAMPOS_CILINDRO, CAMPOS_DATAS } from "../../form-extintor";
import { CampoNumero } from "../../numero";
import { focar } from "../../protecao";
import { useSessao } from "../../sessao";
import { DatasMudadas, Inspecionar } from "./inspecao";
import { Manutencao } from "./manutencao";
import { Desfazer, Editar, TrocarLocal } from "./paineis";
import { Proximo } from "./proximo";
import { Substituir } from "./substituicao";

const POR_VEZ = 12;
function momento(t: Timestamp | null | undefined, vazio = "aguardando o servidor") {
  // Espaço que não quebra: a hora não fica sozinha na linha de baixo.
  return t ? t.toDate().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }).replace(", ", ",\u00a0") : vazio;
}

function decodificar(texto: string) {
  try {
    return decodeURIComponent(texto);
  } catch {
    return texto;
  }
}

export default function Pagina({ params }: { params: Promise<{ codigo: string }> }) {
  const texto = decodificar(use(params).codigo);
  const codigo = normalizarCodigo(texto);
  /** Filtros da lista de onde a pessoa veio: seguem no endereço. */
  const filtro = lerFiltro(useSearchParams());
  if (!codigo)
    return (
      <Tela titulo="Extintor não encontrado" voltar={`/${consultaDe(filtro)}`}>
        <p role="alert">&quot;{texto}&quot; não é um número de extintor válido.</p>
        <CampoNumero key={texto} inicial={texto} consulta={consultaDe(filtro)} />
      </Tela>
    );
  return <Ficha key={codigo} codigo={codigo} filtro={filtro} />;
}

function Ficha({ codigo, filtro }: { codigo: string; filtro: Filtro }) {
  const router = useRouter();
  const consulta = consultaDe(filtro);
  const voltar = `/${consulta}`;
  const { role } = useSessao();
  const ficha = useDocumento<Extintor>(`extintores/${codigo}`);
  const historico = useColecao<Historico>(`extintores/${codigo}/historico`, "data");
  const locais = useLocais();
  const config = useConfig();
  const hoje = useHoje();
  const [maximo, setMaximo] = useState(POR_VEZ);
  const inspecoes = useColecao<Inspecao>(`extintores/${codigo}/inspecoes`, "data", maximo);
  const [maximoManutencoes, setMaximoManutencoes] = useState(POR_VEZ);
  const manutencoes = useColecao<RegistroManutencao>(`extintores/${codigo}/manutencoes`, "data", maximoManutencoes);
  /** "inspecionar", "manutencao", "substituir", "editar", "trocar" ou o id do item a desfazer. */
  const [aberto, setAberto] = useState("");
  const [aviso, setAviso] = useState("");
  const [iconeAviso, setIconeAviso] = useState<NomeIcone>("em_dia");
  /** A inspeção acabou de ser salva: o aviso mostra o próximo pendente. */
  const [inspecionou, setInspecionou] = useState(false);
  const exclusao = useEnvio();
  const revisao = useEnvio();
  const montado = useMontado();
  /** Ficha recém-cadastrada: o foco vai para o título. */
  const [focarTitulo] = useState(() => entreTelas.focarTitulo);
  useEffect(() => {
    entreTelas.focarTitulo = false;
  }, []);

  const aguardando = espera(ficha, locais, config);
  if (aguardando) return <Tela titulo={codigo} voltar={voltar} foco={focarTitulo}>{aguardando}</Tela>;
  const x = ficha.dados;
  // Só chega aqui com a resposta do servidor: sem ela, a ficha pode existir e a tela continua em Carregando.
  if (!x)
    return (
      <Tela titulo="Extintor não encontrado" voltar={voltar}>
        <p role="alert">Não há extintor com o código {codigo}.</p>
        <CampoNumero inicial={codigo.slice(4)} consulta={consulta} />
        <Link className="botao-2 self-start" href={`/extintores/novo?codigo=${codigo}`}>Cadastrar extintor {codigo}</Link>
      </Tela>
    );

  const abrir = (qual: string) => {
    setAberto(qual);
    setAviso("");
    setInspecionou(false);
  };
  const concluir = (mensagem: string, icone: NomeIcone = "em_dia") => {
    // `aberto` é o do envio: uma gravação que termina tarde não fecha o formulário aberto depois.
    setAberto((a) => (a === aberto ? "" : a));
    setAviso(mensagem);
    setIconeAviso(icone);
    window.scrollTo(0, 0);
  };
  const painel = { extintor: x, codigo, locais, onFechar: () => abrir(""), onConcluir: concluir };
  const fora = x.situacao === "fora_de_uso";
  const status = statusDe(x, hoje, config.diasAviso);
  const prazo = vencimento(x);
  const painelAberto = ["inspecionar", "manutencao", "substituir", "editar", "trocar"].includes(aberto);
  const ultima = inspecoes.dados.find((i) => i.id === x.ultimaInspecaoId);
  const feita =
    !fora && !inspecaoPendente(x, new Date(`${dataLocal()}T12:00`))
      ? `A inspeção deste mês já foi feita${ultima ? ` por ${ultima.inspecionadoPor}` : ""} em ${momento(x.ultimaInspecao)}.`
      : "";
  const emAtencao = !fora && x.situacaoInspecao === "atencao";
  const comDatas = inspecoes.dados.find((i) => i.datasAlteradas);

  function excluir() {
    if (!window.confirm(`Excluir ${codigo} definitivamente? Use só para cadastro feito por engano.`)) return;
    void exclusao.enviar(async () => {
      await excluirExtintor(db!, codigo);
      if (montado.current) router.replace(voltar);
      return true;
    });
  }

  const local = locais.dados.find((l) => l.id === x.localId);
  const campos = (lista: readonly CampoExtintor[]) =>
    lista.map((c): [string, string] => [CAMPOS_EXTINTOR[c], mostrarValor(c, x[c], locais.nomes)]);
  const grupos: [string, [string, string][]][] = [
    ["Datas", campos(CAMPOS_DATAS)],
    ["Local", [
      ["Local", local ? `${local.nome} (${TIPOS_LOCAL[local.tipo]})` : "Local excluído"],
      ["Unidade do local", local?.unidade || "Não informado"],
      ["Setor", local?.setor || "Não informado"],
      ...campos(["localDescricao"]),
    ]],
    ["Cilindro", campos(CAMPOS_CILINDRO)],
    ["Cadastro", [
      ["Código", codigo],
      ...campos(["situacao"]),
      ["Última inspeção", momento(x.ultimaInspecao, "nenhuma")],
      ["Situação da inspeção", x.situacaoInspecao ? ROTULOS_INSPECAO[x.situacaoInspecao] : "Não informado"],
      ["Datas para revisar", x.datasParaRevisar ? "Sim" : "Não"],
      ["Cadastrado em", momento(x.criadoEm)],
      ["Atualizado em", momento(x.atualizadoEm, "Não informado")],
    ]],
  ];
  const problema = emAtencao && <Selo tipo="atencao" />;
  const selo = <><Selo tipo={fora ? "fora" : status} />{problema}</>;
  const rotuloPrazo = prazo.hidrostatico ? "Teste hidrostático" : "Próxima recarga";
  const vencido = !fora && status === "vencido";

  return (
    <Tela
      titulo={codigo}
      subtitulo={[TIPOS_EXTINTOR[x.tipo] ?? x.tipo, local ? nomeDoLocal(local) : "Local excluído"].join(" · ")}
      voltar={voltar}
      menu={!aberto}
      larga
      foco={focarTitulo}
    >
      <AvisoCache leitura={ficha} />
      {aviso && (
        <section aria-label="Aviso" className="cartao flex flex-col gap-3">
          <p key={aviso} ref={focar} tabIndex={-1} role="status" className="flex items-center gap-2 font-semibold outline-none">
            <Icone nome={iconeAviso} />{aviso}
          </p>
          {inspecionou && (
            <Proximo extintor={x} codigo={codigo} locais={locais} filtro={filtro} diasAviso={config.diasAviso} />
          )}
        </section>
      )}
      {painelAberto && !fora && (
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {selo}
          {prazo.data && `${rotuloPrazo}: ${formatarData(prazo.data)}`}
        </p>
      )}

      {aberto === "inspecionar" ? (
        <Inspecionar
          {...painel}
          feita={feita}
          onConcluir={(mensagem, icone) => {
            concluir(mensagem, icone);
            setInspecionou(true);
          }}
        />
      ) : aberto === "manutencao" ? (
        <div className="max-w-3xl"><Manutencao {...painel} /></div>
      ) : aberto === "substituir" ? (
        <div className="max-w-3xl"><Substituir {...painel} /></div>
      ) : aberto === "editar" ? (
        <Editar {...painel} />
      ) : aberto === "trocar" ? (
        <TrocarLocal {...painel} />
      ) : (
        <>
          {emAtencao && (
            <section aria-label="Com problema na inspeção" className="cartao flex flex-col gap-3 border-3 border-foreground">
              <h2 className="flex items-center gap-2 text-lg font-semibold"><Icone nome="atencao" />Com problema na inspeção</h2>
              {ultima ? (
                <>
                  <p>Encontrado na inspeção de {momento(ultima.data)}, por {ultima.inspecionadoPor}:</p>
                  <ul className="list-disc pl-5">
                    {(Object.keys(ITENS_CHECKLIST) as ItemChecklist[]).filter((c) => ultima.checklist[c] === "problema").map((c) => (
                      <li key={c}>{rotuloItem(c, x.tipo)}: {RESPOSTAS.problema}</li>
                    ))}
                  </ul>
                  {ultima.observacao && <p className="whitespace-pre-wrap">Observação: {ultima.observacao}</p>}
                </>
              ) : !x.ultimaInspecaoId ? (
                <p>Esta marca veio da importação da planilha. Não há inspeção registrada no app com os detalhes.</p>
              ) : (
                !inspecoes.carregando && <p>Não foi possível mostrar os detalhes da inspeção.</p>
              )}
              <p>Este aviso sai na próxima inspeção sem problemas.</p>
              <button className="botao-2" data-abre onClick={() => abrir("manutencao")}>Registrar manutenção</button>
            </section>
          )}
          {x.datasParaRevisar && (
            <section aria-label="Datas para revisar" className="cartao flex flex-col gap-3 border-3 border-foreground">
              <h2 className="flex items-center gap-2 text-lg font-semibold"><Icone nome="datas_alteradas" />Datas para revisar</h2>
              {comDatas ? (
                <>
                  <p>Alteradas na inspeção de {momento(comDatas.data)}, por {comDatas.inspecionadoPor}:</p>
                  <DatasMudadas antes={comDatas.datasAnteriores ?? {}} depois={comDatas.datasAlteradas!} />
                </>
              ) : (
                !inspecoes.carregando && <p>A alteração está em uma inspeção mais antiga: veja em Inspeções, abaixo.</p>
              )}
              <p>
                Próximas datas na ficha agora: recarga {formatarData(x.proximaRecarga)}, teste hidrostático{" "}
                {formatarData(x.proximoTesteHidrostatico)}.
              </p>
              <p>Pode haver outras alterações: confira em Inspeções.</p>
              <MensagemErro erro={revisao.erro} />
              <button
                className="botao"
                disabled={revisao.enviando || inspecoes.carregando}
                onClick={() =>
                  void revisao.enviar(async () => {
                    await marcarRevisado(db!, codigo, auth!.currentUser!.uid, x.ultimoHistoricoId);
                    setAviso("Datas marcadas como revisadas.");
                    setIconeAviso("em_dia");
                  })
                }
              >
                {revisao.enviando ? "Salvando..." : "Marcar como revisadas"}
              </button>
            </section>
          )}
          <div className="blocos">
            <section
              aria-label="Situação"
              className={`cartao flex flex-col gap-2 md:col-span-6 lg:col-span-7 ${vencido ? "bg-vencido-forte text-white" : ""}`}
            >
              {vencido ? (
                <p className="flex flex-wrap items-center gap-2 text-2xl font-bold"><Icone nome="vencido" />Vencido{problema}</p>
              ) : (
                <div className="flex flex-wrap gap-2">{selo}</div>
              )}
              {!fora && prazo.data && (
                <>
                  <p>{rotuloPrazo}</p>
                  <p className="text-[clamp(42px,6vw,68px)] leading-none font-semibold tracking-[-0.04em] tabular-nums wrap-normal">
                    {formatarData(prazo.data)}
                  </p>
                </>
              )}
              <Marcas extintor={x} hoje={hoje} />
              {testeSemData(x) && <p>Teste hidrostático sem data.</p>}
            </section>
            <section aria-label="Ações" className="cartao flex flex-col justify-center gap-2.5 md:col-span-6 lg:col-span-5">
              {fora ? (
                <p>Este extintor está fora de uso e não recebe inspeção, manutenção nem substituição.</p>
              ) : (
                <>
                  {feita && <p className="font-semibold">{feita}</p>}
                  <button className={feita || inspecionou ? "botao-2" : "botao"} data-abre onClick={() => abrir("inspecionar")}>
                    <Icone nome="inspecao_pendente" />
                    {feita || inspecionou ? "Registrar outra inspeção" : "Registrar inspeção"}
                  </button>
                  <button className="botao-2" data-abre onClick={() => abrir("manutencao")}>Registrar manutenção</button>
                  <button className="botao-2" data-abre onClick={() => abrir("substituir")}>Substituir extintor</button>
                </>
              )}
            </section>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="botao-2" data-abre onClick={() => abrir("editar")}>Editar</button>
            <button className="botao-2" data-abre onClick={() => abrir("trocar")}>Trocar de local</button>
            <Link className="botao-2" href={`/etiquetas?codigo=${codigo}`}>Imprimir etiqueta</Link>
          </div>
          <div className="grid items-start gap-4 md:grid-cols-2 min-[1400px]:grid-cols-4">
            {grupos.map(([titulo, linhas]) => (
              <section key={titulo} aria-label={titulo} className="cartao">
                <h2 className="text-lg font-semibold">{titulo}</h2>
                <dl className="dados mt-2 tabular-nums">
                  {linhas.map(([nome, valor]) => (
                    <div key={nome}>
                      <dt>{nome}</dt>
                      <dd>{valor}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <section aria-label="Inspeções" className="cartao flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Inspeções</h2>
          {espera(inspecoes) ?? (
            inspecoes.dados.length === 0 ? (
              <p>Nenhuma inspeção registrada.</p>
            ) : (
              <>
                <ul className="registros">
                  {inspecoes.dados.map((i) => {
                    const itens = (Object.keys(ITENS_CHECKLIST) as ItemChecklist[]).filter((c) => i.checklist[c] !== "ok");
                    return (
                      <li key={i.id}>
                        <p className="font-semibold">
                          {momento(i.data)} · {i.inspecionadoPor}
                        </p>
                        <Selo tipo={i.resultado === "atencao" ? "atencao" : "em_dia"}>{ROTULOS_INSPECAO[i.resultado]}</Selo>
                        {itens.length > 0 && (
                          <ul className="list-disc pl-5">
                            {itens.map((c) => (
                              <li key={c}>{rotuloItem(c, x.tipo)}: {RESPOSTAS[i.checklist[c]]}</li>
                            ))}
                          </ul>
                        )}
                        {i.observacao && <p className="whitespace-pre-wrap">Observação: {i.observacao}</p>}
                        {i.datasAlteradas && (
                          <>
                            <p>Datas alteradas:</p>
                            <DatasMudadas antes={i.datasAnteriores ?? {}} depois={i.datasAlteradas} />
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {inspecoes.dados.length >= maximo && (
                  <button type="button" className="botao-2" onClick={() => setMaximo(maximo + POR_VEZ)}>Mostrar mais</button>
                )}
              </>
            )
          )}
        </section>

        <section aria-label="Manutenções" className="cartao flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Manutenções</h2>
          {espera(manutencoes) ?? (
            manutencoes.dados.length === 0 ? (
              <p>Nenhuma manutenção registrada.</p>
            ) : (
              <>
                <ul className="registros">
                  {manutencoes.dados.map((m) => (
                    <li key={m.id}>
                      <p className="font-semibold">{TIPOS_MANUTENCAO[m.tipo] ?? m.tipo} · {formatarData(m.dataServico)}</p>
                      <p>Registrada em {momento(m.data)}, por {m.registradoPor}</p>
                      {m.empresa && <p>Empresa: {m.empresa}</p>}
                      {m.numeroOS && <p>Número da OS: {m.numeroOS}</p>}
                      {m.proximaData && (
                        <p>
                          {m.tipo === "nivel3_teste_hidrostatico" ? "Próximo teste hidrostático" : "Próxima recarga"}:{" "}
                          {formatarData(m.proximaData)}
                        </p>
                      )}
                      {m.proximaRecarga && <p>Próxima recarga: {formatarData(m.proximaRecarga)}</p>}
                      {m.observacao && <p className="whitespace-pre-wrap">Observação: {m.observacao}</p>}
                      {m.novoCodigo && (
                        <Link className="inline-flex min-h-11 items-center underline" href={`/e/${m.novoCodigo}${consulta}`}>
                          Substituído por {m.novoCodigo}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
                {manutencoes.dados.length >= maximoManutencoes && (
                  <button type="button" className="botao-2" onClick={() => setMaximoManutencoes(maximoManutencoes + POR_VEZ)}>
                    Mostrar mais
                  </button>
                )}
              </>
            )
          )}
        </section>

        <section aria-label="Histórico" className="cartao flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Histórico</h2>
          {espera(historico) ?? (
            historico.dados.length === 0 ? (
              <p>Nenhuma alteração registrada.</p>
            ) : (
              <ul className="registros">
                {historico.dados.map((h) => (
                  <li key={h.id}>
                    <p className="font-semibold">
                      {momento(h.data)} · {h.alteradoPor} · {ORIGENS[h.origem] ?? h.origem}
                    </p>
                    <ul className="list-disc pl-5">
                      {h.alteracoes.map((a) => (
                        <li key={a.campo}>
                          {CAMPOS_EXTINTOR[a.campo] ?? a.campo}: {mostrarValor(a.campo, a.valorAntigo, locais.nomes)}
                          {" → "}
                          {mostrarValor(a.campo, a.valorNovo, locais.nomes)}
                        </li>
                      ))}
                    </ul>
                    {aberto === h.id ? (
                      <Desfazer {...painel} item={h} />
                    ) : painelAberto ? null : (
                      <button className="botao-2" data-abre onClick={() => abrir(h.id)}>Desfazer</button>
                    )}
                  </li>
                ))}
              </ul>
            )
          )}
        </section>
      </div>

      {role === "admin" && !aberto && (
        <>
          <MensagemErro erro={exclusao.erro} />
          <button className="botao-2 self-start text-erro" disabled={exclusao.enviando} onClick={excluir}>
            <Icone nome="lixeira" />
            {exclusao.enviando ? "Excluindo..." : "Excluir extintor"}
          </button>
        </>
      )}
    </Tela>
  );
}
