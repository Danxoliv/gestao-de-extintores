"use client";

import { useState } from "react";
import { auth, db } from "@/lib/firebase";
import { alterarExtintor, desfazer } from "@/lib/historico";
import type { CamposExtintor, Extintor, Historico, Valor } from "@/lib/tipos";
import { ErroDados } from "@/lib/validar";
import { ListaValores, MensagemErro, useEnvio, type useLocais } from "../../comum";
import { useErros, type Erros } from "../../erros";
import { FormExtintor, SelectLocal } from "../../form-extintor";
import { Descartar, focar, useProtecao } from "../../protecao";
import { CampoQuem, useQuem } from "../../quem";

type Painel = {
  /** Ficha ao vivo. Os formulários guardam uma cópia ao abrir: é ela que vai em "visto". */
  extintor: Extintor;
  codigo: string;
  locais: ReturnType<typeof useLocais>;
  onFechar: () => void;
  onConcluir: (mensagem: string) => void;
};

const conflito = (e: unknown) => (e instanceof ErroDados && e.motivo === "conflito" ? e.atuais : undefined);

function Cancelar({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  return (
    <button type="button" className="botao-2" disabled={disabled} onClick={onClick}>Cancelar</button>
  );
}

/** Cópia da ficha no momento em que o formulário abriu, e o aviso de conflito. */
function useVisto({ extintor, locais }: Painel, erro: unknown, limparErro: () => void) {
  const [aberto, setAberto] = useState({ visto: extintor, versao: 0 });
  const atuais = conflito(erro);
  const aviso = atuais && (
    <div className="flex flex-col gap-2">
      <p>Valores gravados agora:</p>
      <ListaValores valores={atuais} locais={locais.nomes} />
      <button
        type="button"
        className="botao-2"
        onClick={() => {
          setAberto((a) => ({ visto: { ...extintor, ...atuais }, versao: a.versao + 1 }));
          limparErro();
        }}
      >
        Recarregar com os valores atuais (descarta o que digitei)
      </button>
    </div>
  );
  return { ...aberto, aviso };
}

export function Editar(p: Painel) {
  const { enviando, erro, enviar, limparErro } = useEnvio();
  const [mexeu, setMexeu] = useState(false);
  const { botao, ...protecao } = useProtecao(mexeu, p.onFechar);
  const { visto, versao, aviso } = useVisto(p, erro, () => {
    limparErro();
    setMexeu(false);
  });
  const escolha = useQuem();
  const erros = useErros();
  const { quem } = escolha;

  const salvar = (novo: CamposExtintor) =>
    void enviar(async () => {
      const id = await alterarExtintor(db!, { codigo: p.codigo, visto, novo, alteradoPor: quem, uid: auth!.currentUser!.uid });
      if (id) escolha.lembrar();
      p.onConcluir(id ? "Alteração salva." : "Nada mudou.");
      return true;
    });

  return (
    <>
      {protecao.perguntando && <Descartar protecao={protecao} enviando={enviando} />}
      <section aria-label="Editar extintor" hidden={protecao.perguntando} onChange={() => setMexeu(true)} className="cartao flex max-w-3xl flex-col gap-4">
        <h2 ref={focar} tabIndex={-1} className="text-xl font-bold">Editar</h2>
        <FormExtintor key={versao} inicial={visto} locais={p.locais.dados} enviando={enviando} onSalvar={salvar} botaoRef={botao} erros={erros}>
          {null}
          <>
            <CampoQuem de={escolha} verbo="alterando" erro={erros.de("quem")} />
            <MensagemErro erro={erro} />
            {aviso}
          </>
        </FormExtintor>
        <Cancelar onClick={protecao.cancelar} disabled={enviando} />
      </section>
    </>
  );
}

export function TrocarLocal(p: Painel) {
  const { enviando, erro, enviar, limparErro } = useEnvio();
  const [mexeu, setMexeu] = useState(false);
  const { botao, ...protecao } = useProtecao(mexeu, p.onFechar);
  const { visto, versao, aviso } = useVisto(p, erro, () => {
    limparErro();
    setMexeu(false);
  });
  const escolha = useQuem();
  const erros = useErros();
  const { quem } = escolha;

  const salvar = (novo: Partial<CamposExtintor>) =>
    void enviar(async () => {
      const id = await alterarExtintor(db!, { codigo: p.codigo, visto, novo, alteradoPor: quem, uid: auth!.currentUser!.uid });
      if (id) escolha.lembrar();
      p.onConcluir(id ? "Local trocado." : "Nada mudou.");
      return true;
    });

  return (
    <>
      {protecao.perguntando && <Descartar protecao={protecao} enviando={enviando} />}
      <section aria-label="Trocar de local" hidden={protecao.perguntando} onChange={() => setMexeu(true)} className="cartao flex max-w-3xl flex-col gap-4">
        <h2 ref={focar} tabIndex={-1} className="text-xl font-bold">Trocar de local</h2>
        <p>A etiqueta (tag) continua a mesma: <strong>{p.codigo}</strong>. Muda só o local do cilindro.</p>
        <FormTroca key={versao} visto={visto} locais={p.locais.dados} onSalvar={salvar} erros={erros}>
          <CampoQuem de={escolha} verbo="trocando o local" erro={erros.de("quem")} />
          <MensagemErro erro={erro} />
          {aviso}
          <button ref={botao} className="botao" disabled={enviando}>{enviando ? "Salvando..." : "Salvar troca"}</button>
        </FormTroca>
        <Cancelar onClick={protecao.cancelar} disabled={enviando} />
      </section>
    </>
  );
}

function FormTroca({ visto, locais, onSalvar, erros, children }: {
  visto: Extintor;
  locais: Painel["locais"]["dados"];
  onSalvar: (novo: Partial<CamposExtintor>) => void;
  erros: Erros;
  children: React.ReactNode;
}) {
  const [localId, setLocalId] = useState(visto.localId);
  const [descricao, setDescricao] = useState(visto.localDescricao ?? "");
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onChange={erros.limpar}
      onSubmit={(e) => {
        e.preventDefault();
        if (erros.conferir(e.currentTarget)) onSalvar({ localId, localDescricao: descricao });
      }}
    >
      <SelectLocal
        valor={localId}
        locais={locais}
        erros={erros}
        onChange={(id) => {
          setLocalId(id);
          // A descrição antiga não vale para outro local.
          setDescricao(id === visto.localId ? (visto.localDescricao ?? "") : "");
        }}
      />
      <label>
        Descrição do local (opcional)
        <input name="localDescricao" className="campo" maxLength={2000} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
      </label>
      {children}
    </form>
  );
}

export function Desfazer(p: Painel & { item: Historico }) {
  const { enviando, erro, enviar } = useEnvio();
  const escolha = useQuem();
  const erros = useErros();
  const { quem } = escolha;
  const { botao, ...protecao } = useProtecao(escolha.mudou, p.onFechar);
  /** Valores de agora que a pessoa viu no aviso de conflito e pode confirmar. */
  const atuais = conflito(erro);
  const [confirmado, setConfirmado] = useState<Partial<CamposExtintor>>();
  const forcarSobre = atuais ?? confirmado;
  const restaurar = Object.fromEntries(
    p.item.alteracoes.map((a): [string, Valor] => [a.campo, a.valorAntigo]),
  ) as Partial<CamposExtintor>;

  return (
    <>
      {protecao.perguntando && <Descartar protecao={protecao} enviando={enviando} />}
      <form
        noValidate
        hidden={protecao.perguntando}
        className="flex flex-col gap-3 self-stretch"
        onChange={erros.limpar}
        onSubmit={(e) => {
          e.preventDefault();
          if (!erros.conferir(e.currentTarget)) return;
          // Guardado para uma falha de rede não perder a confirmação já dada.
          setConfirmado(forcarSobre);
          void enviar(async () => {
            const id = await desfazer(db!, { codigo: p.codigo, item: p.item, tela: p.extintor, alteradoPor: quem, uid: auth!.currentUser!.uid, forcarSobre });
            if (id) escolha.lembrar();
            p.onConcluir(id ? "Alteração desfeita." : "Nada a desfazer: os valores já eram esses.");
            return true;
          });
        }}
      >
        <h3 ref={focar} tabIndex={-1} className="text-lg font-bold">Desfazer alteração</h3>
        {p.item.origem === "manutencao" && (
          <p>
            Desfazer só restaura os campos abaixo. O registro continua em Manutenções e, se foi uma substituição, o
            extintor novo continua cadastrado.
          </p>
        )}
        <p>Será restaurado:</p>
        <ListaValores valores={restaurar} locais={p.locais.nomes} />
        <CampoQuem de={escolha} verbo="desfazendo" erro={erros.de("quem")} />
        <MensagemErro erro={erro} />
        {forcarSobre && (
          <>
            <p>Valores gravados agora. Ao confirmar, o que será restaurado entra sobre eles:</p>
            <ListaValores valores={forcarSobre} locais={p.locais.nomes} />
          </>
        )}
        <button ref={botao} className="botao" disabled={enviando}>
          {enviando ? "Salvando..." : forcarSobre ? "Confirmar e desfazer mesmo assim" : "Confirmar desfazer"}
        </button>
        <Cancelar onClick={protecao.cancelar} disabled={enviando} />
      </form>
    </>
  );
}
