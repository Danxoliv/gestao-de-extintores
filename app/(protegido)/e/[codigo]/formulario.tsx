"use client";

// Peças comuns dos formulários da ficha: inspeção, manutenção e substituição.
import { useState } from "react";
import { flushSync } from "react-dom";
import { ErroDados } from "@/lib/validar";
import { ListaValores, MensagemErro, useEnvio } from "../../comum";
import { comErro, ErroCampo } from "../../erros";
import { useProtecao } from "../../protecao";

/** Id gerado uma vez por formulário, etapas, envio único e a pergunta antes de perder o que foi preenchido. */
export function useFormulario({ novoId, sujo, onFechar }: { novoId: () => string; sujo: boolean; onFechar: () => void }) {
  const [id, setId] = useState(novoId);
  const [etapa, setEtapa] = useState<"form" | "confirmar">("form");
  const envio = useEnvio();
  const { botao, ...protecao } = useProtecao(sujo, onFechar);

  /** Da confirmação para o formulário. */
  function voltar() {
    envio.limparErro();
    flushSync(() => setEtapa("form"));
    botao.current?.focus();
  }

  const enviar = (acao: () => Promise<void>) =>
    void envio.enviar(async () => {
      try {
        await acao();
        return true;
      } catch (e) {
        // O id já foi usado: um novo envio grava outro registro.
        if (e instanceof ErroDados && e.motivo === "ja_existe") setId(novoId());
        throw e;
      }
    });

  return {
    id, setEtapa, voltar, enviar,
    etapa: protecao.perguntando ? ("descartar" as const) : etapa,
    botao,
    enviando: envio.enviando,
    erro: envio.erro,
    limparErro: envio.limparErro,
    cancelar: protecao.cancelar,
    protecao,
  };
}

/** Erro do envio; no conflito, mostra o que está gravado e o botão para recarregar. */
export function AvisoEnvio({ erro, locais, jaExiste, recarregar, onRecarregar }: {
  erro: unknown;
  locais: ReadonlyMap<string, string>;
  jaExiste: string;
  recarregar: string;
  onRecarregar: (atuais: NonNullable<ErroDados["atuais"]>) => void;
}) {
  const atuais = erro instanceof ErroDados && erro.motivo === "conflito" ? erro.atuais : undefined;
  return (
    <>
      <MensagemErro erro={erro} />
      {erro instanceof ErroDados && erro.motivo === "ja_existe" && <p>{jaExiste}</p>}
      {atuais && (
        <div className="flex flex-col gap-2">
          <p>Valores gravados agora:</p>
          <ListaValores valores={atuais} locais={locais} />
          <button type="button" className="botao-2" onClick={() => onRecarregar(atuais)}>{recarregar}</button>
        </div>
      )}
    </>
  );
}

export function CampoDia({ nome, rotulo, valor, onChange, erro, max, dica, obrigatorio }: {
  nome: string;
  rotulo: string;
  valor: string;
  onChange: (v: string) => void;
  erro?: string | false;
  max?: string;
  dica?: string;
  obrigatorio?: boolean;
}) {
  return (
    <div className="min-w-0">
      <label>
        {rotulo}
        <input
          type="date"
          name={nome}
          {...comErro(nome, erro)}
          className="campo"
          max={max}
          required={obrigatorio}
          value={valor}
          onChange={(e) => onChange(e.target.value)}
        />
        {dica && <span className="block text-sm font-normal text-suave">{dica}</span>}
      </label>
      <ErroCampo nome={nome} erro={erro} />
    </div>
  );
}
