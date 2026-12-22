"use client";

import { collection, doc } from "firebase/firestore";
import { useState } from "react";
import { flushSync } from "react-dom";
import { avisoInspecao, avisosDatas, faltas, recarregarDatas } from "@/lib/ficha-inspecao";
import { auth, db } from "@/lib/firebase";
import { formatarData } from "@/lib/formato";
import { camposMudados } from "@/lib/historico";
import { registrarInspecao, rotuloItem } from "@/lib/inspecao";
import { dataLocal } from "@/lib/previa";
import {
  CAMPOS_EXTINTOR, ITENS_CHECKLIST, RESPOSTAS,
  type CampoData, type Checklist, type Datas, type Extintor, type ItemChecklist, type Resposta,
} from "@/lib/tipos";
import { DATAS } from "@/lib/validar";
import type { useLocais } from "../../comum";
import { comErro, ErroCampo } from "../../erros";
import { Icone, type NomeIcone } from "../../icone";
import { Descartar, focar } from "../../protecao";
import { CampoQuem, useQuem } from "../../quem";
import { AvisoEnvio, CampoDia, useFormulario } from "./formulario";

const ITENS = Object.keys(ITENS_CHECKLIST) as ItemChecklist[];

const dia = (d: string | null | undefined) => (d ? formatarData(d) : "Não informado");

export function DatasMudadas({ antes, depois }: { antes: Datas; depois: Datas }) {
  return (
    <ul className="list-disc pl-5">
      {DATAS.filter((c) => c in depois).map((c) => (
        <li key={c}>
          {CAMPOS_EXTINTOR[c]}: {dia(antes[c])} → <strong>{dia(depois[c])}</strong>
        </li>
      ))}
    </ul>
  );
}

const datasDe = (x: Extintor) =>
  Object.fromEntries(DATAS.map((c) => [c, x[c] ?? ""])) as Record<CampoData, string>;

export function Inspecionar({ extintor, codigo, locais, feita, onFechar, onConcluir }: {
  extintor: Extintor;
  codigo: string;
  locais: ReturnType<typeof useLocais>;
  /** Aviso de que a inspeção do mês já foi feita, ou vazio. */
  feita: string;
  onFechar: () => void;
  onConcluir: (mensagem: string, icone?: NomeIcone) => void;
}) {
  const novoId = () => doc(collection(db!, "extintores", codigo, "inspecoes")).id;
  const [visto, setVisto] = useState(extintor);
  const [datas, setDatas] = useState(() => datasDe(extintor));
  const [checklist, setChecklist] = useState<Partial<Checklist>>({});
  const [observacao, setObservacao] = useState("");
  const escolha = useQuem();
  const { quem } = escolha;
  const [tentou, setTentou] = useState(false);
  const [incompletas, setIncompletas] = useState<CampoData[]>([]);

  const mudadas = camposMudados(visto, datas);
  const falta = faltas(checklist, observacao, quem);
  const faltando = (nome: (typeof falta)[number]) => tentou && falta.includes(nome);
  const temProblema = Object.values(checklist).includes("problema");
  const sujo = Object.keys(checklist).length > 0 || !!observacao || escolha.mudou || mudadas.length > 0;

  const formulario = useFormulario({ novoId, sujo, onFechar });
  const { id, etapa, setEtapa, botao, voltar, enviando, erro, enviar, limparErro } = formulario;

  const nomeFalta = (n: (typeof falta)[number]) =>
    n === "quem" ? "Quem está inspecionando" : n === "observacao" ? "Observação" : rotuloItem(n, extintor.tipo);

  const gravar = () =>
    enviar(async () => {
      const resultado = await registrarInspecao(db!, {
        id, codigo, checklist, observacao, inspecionadoPor: quem, uid: auth!.currentUser!.uid, visto,
        novo: datas,
      });
      escolha.lembrar();
      onConcluir(avisoInspecao(checklist, extintor.tipo), resultado === "atencao" ? "atencao" : undefined);
    });

  function enviarForm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const campo = (nome: string) => form.querySelector<HTMLInputElement>(`[name="${nome}"]`);
    // Data digitada pela metade chega como vazia: não pode virar "apagar a data".
    const ruins = DATAS.filter((c) => campo(c)?.validity.badInput);
    // Antes do foco, para o leitor de tela já encontrar a descrição do erro.
    flushSync(() => {
      setIncompletas(ruins);
      setTentou(true);
    });
    const primeiro = falta[0] ?? ruins[0];
    if (primeiro) {
      const el = campo(primeiro);
      el?.closest("details")?.setAttribute("open", "");
      el?.focus();
      return;
    }
    limparErro();
    if (mudadas.length > 0) setEtapa("confirmar");
    else gravar();
  }

  const aviso = (
    <AvisoEnvio
      erro={erro}
      locais={locais.nomes}
      jaExiste="Confira em Inspeções, abaixo. Se enviar de novo, será gravada outra inspeção."
      recarregar="Recarregar as datas (mantém o checklist)"
      onRecarregar={(conflito) => {
        const agora = { ...extintor, ...conflito };
        setDatas(recarregarDatas(datas, visto, agora, conflito));
        setVisto(agora);
        voltar();
      }}
    />
  );

  const campoData = (c: CampoData) => (
    <CampoDia
      key={c}
      nome={c}
      rotulo={CAMPOS_EXTINTOR[c]}
      valor={datas[c]}
      erro={incompletas.includes(c) ? "Data incompleta." : ""}
      onChange={(v) => setDatas({ ...datas, [c]: v })}
    />
  );

  const avisos = avisosDatas(datas, mudadas, dataLocal());

  return (
    <section aria-label="Registrar inspeção" className="flex flex-col gap-4">
      <h2 ref={focar} tabIndex={-1} className="text-xl font-bold">Registrar inspeção</h2>
      <p className="faixa"><strong>{codigo}</strong> · {Object.keys(checklist).length} de {ITENS.length}<span className="sr-only"> itens respondidos</span></p>
      {feita && <p className="font-semibold">{feita} Você pode registrar outra.</p>}

      <form noValidate onSubmit={enviarForm} hidden={etapa !== "form"} className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(320px,2fr)]">
        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          {ITENS.map((item) => (
            <fieldset key={item} role="radiogroup" {...comErro(item, faltando(item))} className="cartao rounded-m p-4">
              {/* float: a legenda fica dentro do cartão, não sobre a borda dele. */}
              <legend className="float-left w-full font-semibold">{rotuloItem(item, extintor.tipo)}</legend>
              {faltando(item) && <p id={`erro-${item}`} className="clear-both font-semibold text-erro">⚠ Falta responder.</p>}
              <div className="clear-both grid grid-cols-3 gap-2 pt-2.5">
                {(Object.entries(RESPOSTAS) as [Resposta, string][]).map(([valor, texto]) => (
                  <label key={valor} className="resposta" data-valor={valor}>
                    <input
                      type="radio"
                      name={item}
                      checked={checklist[item] === valor}
                      onChange={() => setChecklist({ ...checklist, [item]: valor })}
                    />
                    {texto}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <div className="cartao">
            <fieldset className="flex min-w-0 flex-col gap-3">
              <legend className="mb-1 text-lg font-semibold">Datas</legend>
              <p>Compare com a etiqueta do cilindro e corrija o que estiver diferente.</p>
              {(["proximaRecarga", "proximoTesteHidrostatico"] as const).map(campoData)}
              <details className="sanfona">
                <summary>Última recarga e último teste<Icone nome="seta" /></summary>
                <div className="flex flex-col gap-3">
                  {(["ultimaRecarga", "ultimoTesteHidrostatico"] as const).map(campoData)}
                </div>
              </details>
            </fieldset>
          </div>

          <div className="cartao flex flex-col gap-4">
            <div>
              <label>
                Observação{temProblema ? " (obrigatória: há problema)" : " (opcional)"}
                <textarea
                  name="observacao"
                  className="campo"
                  maxLength={2000}
                  rows={3}
                  required={temProblema}
                  {...comErro("observacao", faltando("observacao"))}
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                />
              </label>
              <ErroCampo nome="observacao" erro={faltando("observacao") && "Descreva o problema."} />
            </div>

            <CampoQuem de={escolha} verbo="inspecionando" erro={faltando("quem") && "Escolha o nome."} />

            {tentou && falta.length > 0 && (
              <p role="alert" className="font-semibold text-erro">Falta preencher: {falta.map(nomeFalta).join("; ")}.</p>
            )}
            {etapa === "form" && aviso}
            <button ref={botao} className="botao" disabled={enviando}>{enviando ? "Salvando..." : "Salvar inspeção"}</button>
            <button type="button" className="botao-2" disabled={enviando} onClick={formulario.cancelar}>
              Cancelar
            </button>
          </div>
        </div>
      </form>

      {etapa === "confirmar" && (
        <div className="cartao flex max-w-2xl flex-col gap-3 border-2 border-foreground">
          <h3 ref={focar} tabIndex={-1} className="text-lg font-bold">Confirme as datas alteradas</h3>
          <DatasMudadas
            antes={visto}
            depois={Object.fromEntries(DATAS.filter((c) => mudadas.includes(c)).map((c) => [c, datas[c]]))}
          />
          {avisos.length > 0 && (
            <div role="alert" className="border-l-4 border-erro pl-3 font-semibold text-erro">
              {avisos.map((a) => <p key={a}>⚠ Atenção: {a}</p>)}
            </div>
          )}
          <p>Inspecionando como <strong>{quem}</strong></p>
          {aviso}
          <button type="button" className="botao" disabled={enviando} onClick={gravar}>
            {enviando ? "Salvando..." : "Confirmar"}
          </button>
          <button type="button" className="botao-2" disabled={enviando} onClick={voltar}>Voltar</button>
        </div>
      )}

      {etapa === "descartar" && <Descartar protecao={formulario.protecao} enviando={enviando} />}
    </section>
  );
}
