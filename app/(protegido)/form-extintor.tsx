"use client";

import { useState } from "react";
import { doFormulario, nomeDoLocal, paraFormulario, type Formulario } from "@/lib/formato";
import {
  CAMPOS_EXTINTOR, SITUACOES, TIPOS_EXTINTOR,
  type CampoExtintor, type CamposExtintor, type Local,
} from "@/lib/tipos";
import { DATAS, validarCampo } from "@/lib/validar";
import { comErro, ErroCampo, type Erros } from "./erros";

export const CAMPOS_DATAS: CampoExtintor[] = ["proximaRecarga", "proximoTesteHidrostatico", "ultimaRecarga", "ultimoTesteHidrostatico"];
/** Todo campo sem outro grupo cai aqui: um campo novo nunca some da ficha nem do formulário. */
export const CAMPOS_CILINDRO = (Object.keys(CAMPOS_EXTINTOR) as CampoExtintor[]).filter(
  (c) => !CAMPOS_DATAS.includes(c) && !["localId", "localDescricao", "situacao"].includes(c),
);
const MODO: Partial<Record<CampoExtintor, "decimal" | "numeric">> = { carga: "decimal", anoFabricacao: "numeric" };
const INVALIDO: Partial<Record<CampoExtintor, string>> = {
  carga: "Digite só o número, maior que zero, como 4,5.",
  anoFabricacao: "Digite o ano só com números, como 2020.",
};

export function SelectLocal({ valor, locais, onChange, erros }: {
  valor: string;
  locais: (Local & { id: string })[];
  onChange: (id: string) => void;
  erros: Erros;
}) {
  return (
    <div className="min-w-0">
      <label>
        {CAMPOS_EXTINTOR.localId}
        <select name="localId" {...comErro("localId", erros.de("localId"))} className="campo" required value={valor} onChange={(e) => onChange(e.target.value)}>
          <option value="">Escolha o local</option>
          {/* Sem esta opção, um local excluído sumiria do campo sem aviso. */}
          {valor && !locais.some((l) => l.id === valor) && <option value={valor}>Local excluído</option>}
          {locais.map((l) => (
            <option key={l.id} value={l.id}>{nomeDoLocal(l)}</option>
          ))}
        </select>
      </label>
      <ErroCampo nome="localId" erro={erros.de("localId")} />
    </div>
  );
}

/** Grupo de campos com título: uma coluna no celular, duas no computador. */
export function Grupo({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-lg font-semibold">{titulo}</legend>
      <div className="grid items-start gap-4 md:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export function FormExtintor({
  inicial, locais, enviando, onSalvar, erros, outrosErros, children, soCilindro, textoBotao = "Salvar", botaoRef,
}: {
  inicial: Partial<CamposExtintor>;
  locais: (Local & { id: string })[];
  enviando: boolean;
  onSalvar: (dados: CamposExtintor) => void;
  erros: Erros;
  /** Erros dos campos extras, pelo nome do campo. */
  outrosErros?: Record<string, string | false>;
  /** Substituição: o cilindro novo herda local, descrição e situação. */
  soCilindro?: boolean;
  textoBotao?: string;
  botaoRef?: React.Ref<HTMLButtonElement>;
  /** Campos extras no topo e mensagens antes do botão. */
  children: [React.ReactNode, React.ReactNode];
}) {
  const [f, setF] = useState<Formulario>(() => paraFormulario(inicial));
  const mudar = (c: CampoExtintor) => (v: string) => setF((a) => ({ ...a, [c]: v }));

  /** O que a gravação recusaria. Só nos campos alterados, como ela. */
  function invalidos(dados: CamposExtintor) {
    const antes = paraFormulario(inicial);
    const ruins: Record<string, string> = {};
    for (const c of [...CAMPOS_DATAS, ...CAMPOS_CILINDRO]) {
      if (f[c] === antes[c]) continue;
      try {
        validarCampo(c, dados[c] ?? null);
      } catch (e) {
        ruins[c] = INVALIDO[c] ?? (e as Error).message;
      }
    }
    return ruins;
  }

  const campo = (c: CampoExtintor) => (
    <div key={c} className="min-w-0">
      <label>
        {CAMPOS_EXTINTOR[c]} (opcional)
        <input
          name={c}
          {...comErro(c, erros.de(c))}
          className="campo"
          type={(DATAS as readonly string[]).includes(c) ? "date" : "text"}
          maxLength={2000}
          inputMode={MODO[c]}
          value={f[c]}
          onChange={(e) => mudar(c)(e.target.value)}
        />
      </label>
      <ErroCampo nome={c} erro={erros.de(c)} />
    </div>
  );
  const escolha = (c: "tipo" | "situacao", opcoes: Record<string, string>) => (
    <div key={c} className="min-w-0">
      <label>
        {CAMPOS_EXTINTOR[c]}
        <select name={c} {...comErro(c, erros.de(c))} className="campo" required value={f[c]} onChange={(e) => mudar(c)(e.target.value)}>
          <option value="">Escolha {c === "tipo" ? "o tipo" : "a situação"}</option>
          {Object.entries(opcoes).map(([v, texto]) => (
            <option key={v} value={v}>{texto}</option>
          ))}
        </select>
      </label>
      <ErroCampo nome={c} erro={erros.de(c)} />
    </div>
  );

  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onChange={erros.limpar}
      onSubmit={(e) => {
        e.preventDefault();
        const dados = doFormulario(f);
        if (erros.conferir(e.currentTarget, { ...invalidos(dados), ...outrosErros })) onSalvar(dados);
      }}
    >
      {children[0]}
      <Grupo titulo="Datas">{CAMPOS_DATAS.map(campo)}</Grupo>
      {!soCilindro && (
        <Grupo titulo="Local">
          <SelectLocal valor={f.localId} locais={locais} onChange={mudar("localId")} erros={erros} />
          {campo("localDescricao")}
        </Grupo>
      )}
      <Grupo titulo="Cilindro">
        {CAMPOS_CILINDRO.map((c) => (c === "tipo" ? escolha(c, TIPOS_EXTINTOR) : campo(c)))}
      </Grupo>
      {!soCilindro && <Grupo titulo="Cadastro">{escolha("situacao", SITUACOES)}</Grupo>}
      {children[1]}
      <button ref={botaoRef} className="botao" disabled={enviando}>
        {enviando ? "Salvando..." : textoBotao}
      </button>
    </form>
  );
}
