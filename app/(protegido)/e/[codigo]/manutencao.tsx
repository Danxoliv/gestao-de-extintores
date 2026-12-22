"use client";

import { collection, doc } from "firebase/firestore";
import { useState } from "react";
import { flushSync } from "react-dom";
import { avisosManutencao, datasDaManutencao, faltasManutencao, type CampoManutencao, type FichaManutencao } from "@/lib/ficha-manutencao";
import { auth, db } from "@/lib/firebase";
import { registrarManutencao } from "@/lib/manutencao";
import { formatarData } from "@/lib/formato";
import { SITUACOES, TIPOS_MANUTENCAO, type Extintor } from "@/lib/tipos";
import { useHoje, type useLocais } from "../../comum";
import { comErro, ErroCampo } from "../../erros";
import { Descartar, focar } from "../../protecao";
import { CampoQuem, useQuem } from "../../quem";
import { DatasMudadas } from "./inspecao";
import { AvisoEnvio, CampoDia, useFormulario } from "./formulario";

const TIPOS = ["nivel2_recarga", "nivel3_teste_hidrostatico", "nivel1"] as const;

export function Caixa({ marcado, onChange, children }: { marcado: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input type="checkbox" className="size-5 shrink-0 accent-current" checked={marcado} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

export function Manutencao({ extintor, codigo, locais, onFechar, onConcluir }: {
  extintor: Extintor;
  codigo: string;
  locais: ReturnType<typeof useLocais>;
  onFechar: () => void;
  onConcluir: (mensagem: string) => void;
}) {
  const hoje = useHoje();
  const [visto, setVisto] = useState(extintor);
  const [campos, setF] = useState<FichaManutencao>({ tipo: "", dataServico: "", proximaData: "", recarregado: false, proximaRecarga: "" });
  /** undefined enquanto a pessoa não mexe: a data do serviço acompanha o dia. */
  const [dataDigitada, setData] = useState<string>();
  const f: FichaManutencao = { ...campos, dataServico: dataDigitada ?? hoje };
  const [extras, setExtras] = useState({ empresa: "", numeroOS: "", observacao: "" });
  const [voltarAtivo, setVoltarAtivo] = useState(false);
  const escolha = useQuem();
  const { quem } = escolha;
  const [tentou, setTentou] = useState(false);

  const sujo =
    !!f.tipo || f.dataServico !== hoje || Object.values(extras).some(Boolean) || voltarAtivo || escolha.mudou;
  const formulario = useFormulario({
    novoId: () => doc(collection(db!, "extintores", codigo, "manutencoes")).id, sujo, onFechar,
  });
  const { id, etapa, setEtapa, botao, voltar, enviando, erro, enviar, limparErro } = formulario;

  const teste = f.tipo === "nivel3_teste_hidrostatico";
  const falta = faltasManutencao(f, quem, hoje);
  const erroDe = (c: CampoManutencao) => (tentou ? falta[c] : undefined);
  const emManutencao = visto.situacao === "em_manutencao";
  const novas = datasDaManutencao(f);
  const avisos = avisosManutencao(visto, novas, hoje);

  const gravar = () =>
    enviar(async () => {
      await registrarManutencao(db!, {
        ...extras, id, codigo, visto, tipo: f.tipo as Exclude<FichaManutencao["tipo"], "">, dataServico: f.dataServico,
        proximaData: f.tipo === "nivel1" ? null : f.proximaData,
        proximaRecarga: teste && f.recarregado ? f.proximaRecarga : null,
        voltarAtivo: emManutencao && voltarAtivo,
        registradoPor: quem, uid: auth!.currentUser!.uid,
      });
      escolha.lembrar();
      onConcluir("Manutenção registrada.");
    });

  function enviarForm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Antes do foco, para o leitor de tela já encontrar a descrição do erro.
    flushSync(() => setTentou(true));
    const primeiro = Object.keys(falta)[0];
    if (primeiro) {
      e.currentTarget.querySelector<HTMLElement>(`[name="${primeiro}"]`)?.focus();
      return;
    }
    limparErro();
    // A partir da confirmação a data não muda sozinha: grava o que foi conferido.
    setData(f.dataServico);
    setEtapa("confirmar");
  }

  const aviso = (
    <AvisoEnvio
      erro={erro}
      locais={locais.nomes}
      jaExiste="Confira em Manutenções, abaixo. Se enviar de novo, será gravado outro registro."
      recarregar="Recarregar a ficha (mantém o que digitei)"
      onRecarregar={(atuais) => {
        setVisto({ ...extintor, ...atuais });
        voltar();
      }}
    />
  );

  return (
    <section aria-label="Registrar manutenção" className="flex flex-col gap-4">
      <h2 ref={focar} tabIndex={-1} className="text-xl font-bold">Registrar manutenção</h2>

      <form noValidate onSubmit={enviarForm} hidden={etapa !== "form"} className="cartao flex flex-col gap-4">
        <fieldset role="radiogroup" {...comErro("tipo", erroDe("tipo"))} className="flex min-w-0 flex-col gap-2">
          <legend className="mb-1 font-semibold">Tipo de serviço</legend>
          {TIPOS.map((t) => (
            <label
              key={t}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-p border border-campo p-3 has-[:checked]:border-4 has-[:checked]:border-foreground has-[:checked]:font-bold"
            >
              <input
                type="radio"
                name="tipo"
                className="size-5 shrink-0 accent-current"
                checked={f.tipo === t}
                // A próxima data de um tipo não vale para outro.
                onChange={() => setF({ ...f, tipo: t, proximaData: "", recarregado: false, proximaRecarga: "" })}
              />
              {TIPOS_MANUTENCAO[t]}
            </label>
          ))}
          <ErroCampo nome="tipo" erro={erroDe("tipo")} />
        </fieldset>

        <CampoDia
          nome="dataServico"
          rotulo="Data do serviço"
          max={hoje}
          valor={f.dataServico}
          erro={erroDe("dataServico")}
          onChange={setData}
        />

        {(f.tipo === "nivel2_recarga" || teste) && (
          <CampoDia
            nome="proximaData"
            rotulo={teste ? "Próximo teste hidrostático" : "Próxima recarga"}
            dica="Copie da etiqueta: o app não calcula esta data."
            valor={f.proximaData}
            erro={erroDe("proximaData")}
            onChange={(v) => setF({ ...f, proximaData: v })}
          />
        )}
        {teste && (
          <>
            <Caixa marcado={f.recarregado} onChange={(v) => setF({ ...f, recarregado: v })}>Também foi recarregado</Caixa>
            {f.recarregado && (
              <CampoDia
                nome="proximaRecarga"
                rotulo="Próxima recarga"
                dica="Copie da etiqueta: o app não calcula esta data."
                valor={f.proximaRecarga}
                erro={erroDe("proximaRecarga")}
                onChange={(v) => setF({ ...f, proximaRecarga: v })}
              />
            )}
          </>
        )}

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

        {emManutencao && <Caixa marcado={voltarAtivo} onChange={setVoltarAtivo}>Voltar para Ativo</Caixa>}

        <CampoQuem de={escolha} verbo="registrando a manutenção" erro={erroDe("quem")} />

        {etapa === "form" && aviso}
        <button ref={botao} className="botao">Salvar manutenção</button>
        <button type="button" className="botao-2" onClick={formulario.cancelar}>Cancelar</button>
      </form>

      {etapa === "confirmar" && (
        <div className="cartao flex max-w-2xl flex-col gap-3 border-2 border-foreground">
          <h3 ref={focar} tabIndex={-1} className="text-lg font-bold">Confirme a manutenção</h3>
          <p>{f.tipo && TIPOS_MANUTENCAO[f.tipo]}</p>
          <p>Data do serviço: <strong>{formatarData(f.dataServico)}</strong></p>
          {Object.keys(novas).length > 0 ? (
            <DatasMudadas antes={visto} depois={novas} />
          ) : (
            <p>Nenhuma data da ficha muda.</p>
          )}
          {emManutencao && voltarAtivo && <p>Situação: {SITUACOES.em_manutencao} → <strong>{SITUACOES.ativo}</strong></p>}
          <p>Registrando como <strong>{quem}</strong></p>
          {avisos.length > 0 && (
            <div role="alert" className="border-l-4 border-erro pl-3 font-semibold text-erro">
              {avisos.map((a) => <p key={a}>⚠ Atenção: {a}</p>)}
            </div>
          )}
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
