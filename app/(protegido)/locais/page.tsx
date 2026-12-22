"use client";

import Link from "next/link";
import { useState } from "react";
import { consultaDe } from "@/lib/filtro";
import { db } from "@/lib/firebase";
import { combina } from "@/lib/formato";
import { criarLocal, editarLocal, excluirLocal } from "@/lib/locais";
import { TIPOS_LOCAL, type Extintor, type Local, type TipoLocal } from "@/lib/tipos";
import { ErroDados } from "@/lib/validar";
import { AvisoCache, espera, MensagemErro, Tela, useEnvio, useLocais } from "../comum";
import { useColecao } from "../dados";
import { comErro, ErroCampo, useErros } from "../erros";
import { Descartar, focar, useProtecao } from "../protecao";
import { useSessao } from "../sessao";

const OPCIONAIS = { unidade: "Unidade", setor: "Setor", observacao: "Observação" } as const;

function FormLocal({ inicial, id, onFechar, onSalvo }: {
  inicial?: Local;
  id?: string;
  onFechar: () => void;
  onSalvo: (nome: string) => void;
}) {
  const { enviando, erro, enviar, limparErro } = useEnvio();
  const erros = useErros();
  const doLocal = (): Local => ({
    nome: inicial?.nome ?? "",
    tipo: inicial?.tipo ?? "ponto",
    unidade: inicial?.unidade ?? "",
    setor: inicial?.setor ?? "",
    observacao: inicial?.observacao ?? "",
  });
  const [f, setF] = useState<Local>(doLocal);
  /** Como o local estava ao abrir o formulário: é o que detecta a alteração de outra pessoa. */
  const [visto, setVisto] = useState<Local>(doLocal);
  const mudar = (c: keyof Local, v: string) => setF((a) => ({ ...a, [c]: v }));
  const sujo = (Object.keys(f) as (keyof Local)[]).some((c) => f[c] !== visto[c]);
  const { botao, ...protecao } = useProtecao(sujo, onFechar);

  return (
    <>
      {protecao.perguntando && <Descartar protecao={protecao} enviando={enviando} />}
      <form
        noValidate
        hidden={protecao.perguntando}
        className="flex flex-col gap-3"
        onChange={erros.limpar}
        onSubmit={(e) => {
          e.preventDefault();
          if (!erros.conferir(e.currentTarget, { nome: !f.nome.trim() && "Preencha este campo." })) return;
          void enviar(async () => {
            if (id) await editarLocal(db!, id, f, visto);
            else await criarLocal(db!, f);
            onFechar();
            onSalvo(f.nome.trim());
            return true;
          });
        }}
      >
        <h2 ref={focar} tabIndex={-1} className="text-xl font-bold">{id ? "Editar local" : "Novo local"}</h2>
        <label>
          Tipo
          <select className="campo" value={f.tipo} onChange={(e) => mudar("tipo", e.target.value as TipoLocal)}>
            {Object.entries(TIPOS_LOCAL).map(([v, texto]) => (
              <option key={v} value={v}>{texto}</option>
            ))}
          </select>
        </label>
        <div>
          <label>
            {f.tipo === "veiculo" ? "Identificação do veículo" : "Nome"}
            <input name="nome" {...comErro("nome", erros.de("nome"))} className="campo" required maxLength={200} value={f.nome} onChange={(e) => mudar("nome", e.target.value)} />
          </label>
          <ErroCampo nome="nome" erro={erros.de("nome")} />
        </div>
        {(Object.keys(OPCIONAIS) as (keyof typeof OPCIONAIS)[]).map((c) => (
          <label key={c}>
            {OPCIONAIS[c]} (opcional)
            <input name={c} className="campo" maxLength={2000} value={f[c] ?? ""} onChange={(e) => mudar(c, e.target.value)} />
          </label>
        ))}
        <MensagemErro erro={erro} />
        {erro instanceof ErroDados && erro.motivo === "conflito" && (
          <button
            type="button"
            className="botao-2"
            onClick={() => {
              setF(doLocal());
              setVisto(doLocal());
              limparErro();
            }}
          >
            Recarregar com os valores atuais (descarta o que digitei)
          </button>
        )}
        <button ref={botao} className="botao" disabled={enviando}>{enviando ? "Salvando..." : "Salvar"}</button>
        <button type="button" className="botao-2" disabled={enviando} onClick={protecao.cancelar}>Cancelar</button>
      </form>
    </>
  );
}

export default function Locais() {
  const { role } = useSessao();
  const locais = useLocais();
  const extintores = useColecao<Extintor>("extintores");
  const exclusao = useEnvio();
  /** "novo", o id do local em edição ou vazio. */
  const [aberto, setAberto] = useState("");
  /** O último local salvo; id vazio se é novo. A busca pode esconder o local, então a tela confirma por escrito. */
  const [salvo, setSalvo] = useState<{ id: string; nome: string } | null>(null);
  const [excluindo, setExcluindo] = useState("");
  const [busca, setBusca] = useState("");
  const [tipo, setTipo] = useState("");
  // O local em edição fica, combine ou não: o formulário não pode sumir.
  const vistos = locais.dados.filter(
    (l) => l.id === aberto || ((!tipo || l.tipo === tipo) && combina(busca, [l.nome, l.unidade, l.setor])),
  );

  const abrir = (qual: string) => {
    setSalvo(null);
    setAberto(qual);
  };
  const aviso = salvo && (
    <p ref={focar} tabIndex={-1} role="status" className="font-semibold outline-none">Local salvo: {salvo.nome}</p>
  );

  // Uma gravação que termina tarde só fecha o próprio formulário.
  const fechar = (qual: string) => () => setAberto((a) => (a === qual ? "" : a));

  function excluir(id: string, nome: string) {
    if (!window.confirm(`Excluir o local "${nome}" definitivamente?`)) return;
    setExcluindo(id);
    void exclusao.enviar(() => excluirLocal(db!, id));
  }

  return (
    <Tela titulo="Locais" menu={!aberto}>
      {espera(locais, extintores) ?? (
        <>
          <AvisoCache leitura={locais} />
          {aberto === "novo" ? (
            <div className="cartao">
              <FormLocal onFechar={fechar("novo")} onSalvo={(nome) => setSalvo({ id: "", nome })} />
            </div>
          ) : (
            <button className="botao" data-abre onClick={() => abrir("novo")}>Novo local</button>
          )}
          {!vistos.some((l) => l.id === salvo?.id) && aviso}
          {locais.dados.length === 0 ? <p>Nenhum local cadastrado.</p> : (
            <div className="grid gap-2.5 md:grid-cols-[minmax(0,1fr)_14rem]">
              <label>
                Buscar por nome, unidade ou setor
                <input className="campo" type="search" value={busca} onChange={(e) => { setSalvo(null); setBusca(e.target.value); }} />
              </label>
              <label>
                Tipo
                <select className="campo" value={tipo} onChange={(e) => { setSalvo(null); setTipo(e.target.value); }}>
                  <option value="">Todos</option>
                  {Object.entries(TIPOS_LOCAL).map(([v, texto]) => (
                    <option key={v} value={v}>{texto}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <p role="status">{locais.dados.length > 0 && vistos.length === 0 && "Nenhum local encontrado."}</p>
          <ul className="flex flex-col gap-2">
            {vistos.map((l) => {
              const daqui = extintores.dados.filter((x) => x.localId === l.id);
              const fora = daqui.filter((x) => x.situacao === "fora_de_uso").length;
              return (
                <li key={l.id} className="cartao flex flex-col gap-2">
                  {aberto === l.id ? (
                    <FormLocal id={l.id} inicial={l} onFechar={fechar(l.id)} onSalvo={(nome) => setSalvo({ id: l.id, nome })} />
                  ) : (
                    <>
                      {salvo?.id === l.id && aviso}
                      <p>
                        <strong>{l.nome}</strong> · {TIPOS_LOCAL[l.tipo]}
                        <br />
                        {[l.unidade, l.setor, l.observacao].filter(Boolean).join(" · ")}
                      </p>
                      <p>
                        {daqui.length === 0 ? "0 extintores" : (
                          <Link className="inline-flex min-h-11 items-center font-semibold underline underline-offset-3" href={`/${consultaDe({ local: l.id })}`} prefetch={false}>
                            {daqui.length} {daqui.length === 1 ? "extintor" : "extintores"}<span className="sr-only"> em {l.nome}: ver a lista</span>
                          </Link>
                        )}
                        {fora > 0 && `, ${fora} fora de uso`}
                      </p>
                      {excluindo === l.id && <MensagemErro erro={exclusao.erro} />}
                      <div className="flex flex-wrap gap-2">
                        <button className="botao-2" data-abre onClick={() => abrir(l.id)} aria-label={`Editar ${l.nome}`}>Editar</button>
                        {role === "admin" && (
                          <button
                            className="botao-2 text-erro"
                            disabled={exclusao.enviando}
                            onClick={() => excluir(l.id, l.nome)}
                            aria-label={`Excluir ${l.nome}`}
                          >
                            Excluir
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Tela>
  );
}
