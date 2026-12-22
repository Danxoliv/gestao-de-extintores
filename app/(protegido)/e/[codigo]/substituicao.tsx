"use client";

import { collection, doc } from "firebase/firestore";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { proximoCodigo } from "@/lib/codigo";
import { auth, db } from "@/lib/firebase";
import { consultaDe, lerFiltro } from "@/lib/filtro";
import { formatarData, nomeDoLocal } from "@/lib/formato";
import { substituirExtintor } from "@/lib/manutencao";
import { ROTULOS_STATUS, statusDe } from "@/lib/status";
import { CAMPOS_EXTINTOR, SITUACOES, type CampoExtintor, type CamposExtintor, type Extintor } from "@/lib/tipos";
import { limpar } from "@/lib/validar";
import { espera, ListaValores, MensagemErro, useHoje, type useLocais } from "../../comum";
import { useColecao } from "../../dados";
import { comErro, ErroCampo, useErros } from "../../erros";
import { FormExtintor, Grupo, SelectLocal } from "../../form-extintor";
import { Icone } from "../../icone";
import { Descartar, focar } from "../../protecao";
import { CampoQuem, useQuem } from "../../quem";
import { AvisoEnvio, CampoDia, useFormulario } from "./formulario";

export function Substituir({ extintor, codigo, locais, onFechar }: {
  extintor: Extintor;
  codigo: string;
  locais: ReturnType<typeof useLocais>;
  onFechar: () => void;
}) {
  const hoje = useHoje();
  const consulta = consultaDe(lerFiltro(useSearchParams()));
  const extintores = useColecao<Extintor>("extintores");
  const [visto, setVisto] = useState(extintor);
  const [destino, setDestino] = useState<"" | "fora_de_uso" | "outro">("");
  const [localId, setLocalId] = useState("");
  const [descricao, setDescricao] = useState("");
  /** undefined enquanto a pessoa não mexe: a data do serviço acompanha o dia. */
  const [dataDigitada, setDataServico] = useState<string>();
  const dataServico = dataDigitada ?? hoje;
  const [extras, setExtras] = useState({ empresa: "", numeroOS: "", observacao: "" });
  const escolha = useQuem();
  const { quem } = escolha;
  const [mexeu, setMexeu] = useState(false);
  const [novo, setNovo] = useState<CamposExtintor>();
  const erros = useErros();
  const [criado, setCriado] = useState("");

  const formulario = useFormulario({
    novoId: () => doc(collection(db!, "extintores", codigo, "manutencoes")).id, sujo: mexeu && !criado, onFechar,
  });
  const { id, etapa, setEtapa, botao, voltar, enviando, erro, enviar, limparErro } = formulario;

  // Lista só do cache pode estar incompleta e sugerir um código já usado.
  const codigos = extintores.doCache ? null : extintores.dados.map((x) => x.id);

  function revisar(dados: CamposExtintor) {
    // Sem nomes na equipe não há campo para as regras do HTML conferirem.
    if (!quem) return erros.mostrar({ quem: "Escolha o nome." });
    limparErro();
    setNovo(dados);
    // A partir da confirmação a data não muda sozinha: grava o que foi conferido.
    setDataServico(dataServico);
    setEtapa("confirmar");
  }

  const gravar = () =>
    enviar(async () => {
      setCriado(
        await substituirExtintor(db!, {
          ...extras, id, codigo, visto, novo: novo!, dataServico, codigos: codigos!,
          destino: destino === "outro" ? { localId, localDescricao: descricao } : "fora_de_uso",
          registradoPor: quem, uid: auth!.currentUser!.uid,
        }),
      );
      escolha.lembrar();
    });

  if (criado)
    return (
      <section key="concluida" aria-label="Substituição concluída" className="cartao flex flex-col gap-3 border-4 border-foreground">
        <h2 ref={focar} tabIndex={-1} className="text-xl font-bold">Extintor substituído</h2>
        <p role="status" className="text-2xl font-bold">Cole a etiqueta {criado} no cilindro novo.</p>
        <Link className="botao text-center" href={`/etiquetas?codigo=${criado}`}>Imprimir etiqueta {criado}</Link>
        <Link className="botao-2" href={`/e/${criado}${consulta}`}>Abrir a ficha de {criado}</Link>
        <button type="button" className="botao-2" onClick={onFechar}>Fechar</button>
      </section>
    );

  let proximo = "";
  let semCodigo: unknown;
  try {
    if (codigos) proximo = proximoCodigo(codigos);
  } catch (e) {
    semCodigo = e;
  }
  const escolhido = locais.dados.find((l) => l.id === localId);
  const paraOnde =
    destino === "fora_de_uso"
      ? SITUACOES.fora_de_uso
      : `${escolhido ? nomeDoLocal(escolhido) : "Local excluído"}${descricao.trim() ? ` (${descricao.trim()})` : ""}`;

  // O que substituirExtintor vai gravar: o novo herda o local e a descrição do antigo.
  const gravado = { ...novo, localId: visto.localId, localDescricao: visto.localDescricao, situacao: "ativo" as const };
  const sempre: CampoExtintor[] = ["tipo", "carga", "proximaRecarga", "proximoTesteHidrostatico"];
  const mostrados = Object.fromEntries(
    (Object.keys(CAMPOS_EXTINTOR) as CampoExtintor[])
      .filter((c) => sempre.includes(c) || limpar(gravado[c]) !== null)
      .map((c) => [c, gravado[c]]),
  ) as Partial<CamposExtintor>;
  const status = statusDe(gravado, hoje, escolha.config.diasAviso);
  const semRecarga =
    !gravado.proximaRecarga &&
    `Sem próxima recarga: o cilindro novo ficará em ${ROTULOS_STATUS[status].replace("⚠ ", "")}${status === "sem_data" ? "" : ", pela data do teste hidrostático"}.`;

  return (
    <section aria-label="Substituir extintor" className="flex flex-col gap-4">
      <h2 ref={focar} tabIndex={-1} className="text-xl font-bold">Substituir extintor</h2>
      <p>
        O cilindro novo ganha uma etiqueta nova e fica no lugar de <strong>{codigo}</strong>. O antigo continua com a
        etiqueta {codigo} e com o histórico dele.
      </p>

      <div hidden={etapa !== "form"} onChange={() => setMexeu(true)} className="cartao flex flex-col gap-4">
        <FormExtintor
          inicial={{}}
          locais={locais.dados}
          enviando={false}
          onSalvar={revisar}
          soCilindro
          textoBotao="Revisar substituição"
          botaoRef={botao}
          erros={erros}
        >
          <h3 className="text-lg font-bold">Cilindro novo</h3>
          <>
            <fieldset role="radiogroup" {...comErro("destino", erros.de("destino"))} className="flex min-w-0 flex-col gap-2">
              <legend className="mb-1 text-lg font-semibold">Para onde vai o antigo ({codigo})</legend>
              {([["fora_de_uso", SITUACOES.fora_de_uso], ["outro", "Outro local"]] as const).map(([valor, texto]) => (
                <label key={valor} className="flex min-h-11 items-center gap-3">
                  <input
                    type="radio"
                    name="destino"
                    className="size-5 shrink-0 accent-current"
                    required
                    checked={destino === valor}
                    onChange={() => setDestino(valor)}
                  />
                  {texto}
                </label>
              ))}
              <ErroCampo nome="destino" erro={erros.de("destino")} />
            </fieldset>
            {destino === "outro" && (
              <div className="grid items-start gap-4 md:grid-cols-2">
                <SelectLocal valor={localId} locais={locais.dados.filter((l) => l.id !== visto.localId)} onChange={setLocalId} erros={erros} />
                <label>
                  Descrição do local (opcional)
                  <input className="campo" maxLength={2000} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
                </label>
              </div>
            )}
            <Grupo titulo="Serviço">
              <CampoDia nome="dataServico" rotulo="Data do serviço" obrigatorio max={hoje} valor={dataServico} erro={erros.de("dataServico")} onChange={setDataServico} />
              <label>
                Empresa (opcional)
                <input className="campo" maxLength={2000} value={extras.empresa} onChange={(e) => setExtras({ ...extras, empresa: e.target.value })} />
              </label>
              <label>
                Número da OS (opcional)
                <input className="campo" maxLength={2000} value={extras.numeroOS} onChange={(e) => setExtras({ ...extras, numeroOS: e.target.value })} />
              </label>
              <label>
                Observação (opcional)
                <textarea className="campo" maxLength={2000} rows={3} value={extras.observacao} onChange={(e) => setExtras({ ...extras, observacao: e.target.value })} />
              </label>
            </Grupo>
            <CampoQuem de={escolha} verbo="substituindo" erro={erros.de("quem")} />
          </>
        </FormExtintor>
        <button type="button" className="botao-2" onClick={formulario.cancelar}>Cancelar</button>
      </div>

      {etapa === "confirmar" && (
        <div className="cartao flex max-w-2xl flex-col gap-3 border-2 border-foreground">
          <h3 ref={focar} tabIndex={-1} className="text-lg font-bold">Confirme a substituição</h3>
          <p>Antigo: <strong>{codigo}</strong> → {paraOnde}</p>
          <div>
            <p>Cilindro novo:</p>
            <ListaValores valores={mostrados} locais={locais.nomes} />
          </div>
          {semRecarga && (
            <p className="flex items-center gap-2 font-semibold">
              <Icone nome={status} />{semRecarga}
            </p>
          )}
          <p>Data do serviço: <strong>{formatarData(dataServico)}</strong></p>
          <p>Substituindo como <strong>{quem}</strong></p>
          <MensagemErro erro={semCodigo} />
          {espera(extintores) ??
            (semCodigo ? null : codigos ? (
              <p>Novo: etiqueta <strong>{proximo}</strong> (sugerida), ativo, no lugar do antigo.</p>
            ) : (
              <p role="status">Aguardando o servidor para escolher a próxima etiqueta...</p>
            ))}
          <AvisoEnvio
            erro={erro}
            locais={locais.nomes}
            jaExiste="Confira em Manutenções, abaixo. Se enviar de novo, será cadastrado outro cilindro."
            recarregar="Recarregar a ficha (mantém o que digitei)"
            onRecarregar={(atuais) => {
              const agora = { ...extintor, ...atuais };
              setVisto(agora);
              if (agora.localId === localId) setLocalId("");
              voltar();
            }}
          />
          <button type="button" className="botao" disabled={enviando || !proximo} onClick={gravar}>
            {enviando ? "Salvando..." : "Confirmar substituição"}
          </button>
          <button type="button" className="botao-2" disabled={enviando} onClick={voltar}>Voltar</button>
        </div>
      )}

      {etapa === "descartar" && <Descartar protecao={formulario.protecao} enviando={enviando} />}
    </section>
  );
}
