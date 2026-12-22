"use client";

import { useState } from "react";
import { salvarConfig } from "@/lib/config";
import { db } from "@/lib/firebase";
import { lerNumero } from "@/lib/formato";
import { ErroDados, MAX_NOME } from "@/lib/validar";
import { espera, MensagemErro, Tela, useConfig, useEnvio } from "../comum";
import { comErro, ErroCampo, useErros } from "../erros";
import { Descartar, useProtecao } from "../protecao";
import { useSessao } from "../sessao";

function Formulario({ nomes, dias, mexeu, onMexeu }: {
  nomes: string[];
  dias: number;
  mexeu: boolean;
  onMexeu: (mexeu: boolean) => void;
}) {
  const { enviando, erro, enviar, limparErro } = useEnvio();
  const erros = useErros();
  const [texto, setTexto] = useState(nomes.join("\n"));
  const [diasAviso, setDiasAviso] = useState(String(dias));
  const [salvo, setSalvo] = useState(false);
  /** O que estava gravado ao abrir (ou ao salvar): é o que detecta a alteração de outra pessoa. */
  const [visto, setVisto] = useState({ nomesEquipe: nomes, diasAviso: dias });
  const { botao, ...protecao } = useProtecao(mexeu);

  return (
    <>
      {protecao.perguntando && <Descartar protecao={protecao} enviando={enviando} />}
      <form
        noValidate
        hidden={protecao.perguntando}
        className="cartao flex flex-col gap-4"
        onChange={(e) => {
          erros.limpar(e);
          setSalvo(false);
          onMexeu(true);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          setSalvo(false);
          const n = lerNumero(diasAviso) ?? 0;
          const certo = erros.conferir(e.currentTarget, {
            nomes: texto.split("\n").some((t) => t.trim().length > MAX_NOME) && `Cada nome vai até ${MAX_NOME} letras.`,
            dias: (!Number.isInteger(n) || n < 1) && "Digite um número inteiro, 1 ou maior.",
          });
          if (!certo) return;
          void enviar(async () => {
            setVisto(await salvarConfig(db!, { nomesEquipe: texto.split("\n"), diasAviso: n }, visto));
            setSalvo(true);
            onMexeu(false);
          });
        }}
      >
        <div>
          <label>
            Nomes da equipe (um por linha)
            <textarea name="nomes" {...comErro("nomes", erros.de("nomes"))} className="campo" rows={8} readOnly={enviando} value={texto} onChange={(e) => setTexto(e.target.value)} />
          </label>
          <ErroCampo nome="nomes" erro={erros.de("nomes")} />
        </div>
        <div>
          <label>
            Avisar quantos dias antes do vencimento
            <input name="dias" {...comErro("dias", erros.de("dias"))} className="campo" inputMode="numeric" required readOnly={enviando} value={diasAviso} onChange={(e) => setDiasAviso(e.target.value)} />
          </label>
          <ErroCampo nome="dias" erro={erros.de("dias")} />
        </div>
        <MensagemErro erro={erro} />
        {erro instanceof ErroDados && erro.motivo === "conflito" && (
          <button
            type="button"
            className="botao-2"
            onClick={() => {
              setTexto(nomes.join("\n"));
              setDiasAviso(String(dias));
              setVisto({ nomesEquipe: nomes, diasAviso: dias });
              limparErro();
              onMexeu(false);
            }}
          >
            Recarregar com os valores atuais (descarta o que digitei)
          </button>
        )}
        {salvo && <p role="status">Configuração salva.</p>}
        <button ref={botao} className="botao" disabled={enviando}>{enviando ? "Salvando..." : "Salvar"}</button>
      </form>
    </>
  );
}

export default function Configuracao() {
  const { role } = useSessao();
  const config = useConfig();
  const [mexeu, setMexeu] = useState(false);
  const aguardando = espera(config);
  return (
    <Tela titulo="Configuração" menu={!mexeu} foco={role === "admin" && !aguardando}>
      {role !== "admin" ? (
        <p role="alert" className="cartao">Só o administrador tem permissão para ver esta tela.</p>
      ) : (
        (aguardando ?? <Formulario nomes={config.nomesEquipe} dias={config.diasAviso} mexeu={mexeu} onMexeu={setMexeu} />)
      )}
    </Tela>
  );
}
