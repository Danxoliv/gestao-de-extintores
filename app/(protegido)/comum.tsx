"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { lerDiasAviso } from "@/lib/config";
import { mensagemErro, mostrarValor } from "@/lib/formato";
import { dataLocal } from "@/lib/previa";
import { inspecaoPendente, ROTULOS_STATUS, type Status } from "@/lib/status";
import {
  CAMPOS_EXTINTOR, ROTULOS_INSPECAO, SITUACOES,
  type CampoExtintor, type CamposExtintor, type ConfigApp, type Extintor, type Local,
} from "@/lib/tipos";
import { useColecao, useDocumento, type Leitura } from "./dados";
import { Icone, NOME_APP, type NomeIcone } from "./icone";
import { Menu } from "./menu";
import { focar } from "./protecao";

/** O que uma tela deixa para a próxima. Some ao recarregar a página. */
export const entreTelas = { consulta: "", focarTitulo: false };

/** Cada tela logada: menu, título e conteúdo. */
export function Tela({ titulo, subtitulo, voltar = "/", menu = true, larga, foco, lado, children }: {
  titulo: string;
  subtitulo?: string;
  /** Endereço do início com os filtros da lista, ou false para não mostrar o link. */
  voltar?: string | false;
  /** false durante um formulário ou gravação: o menu não pode tirar a pessoa da tela e perder os dados. */
  menu?: boolean;
  /** Ocupa a largura do computador. Sem isto, a largura é de leitura e de formulário. */
  larga?: boolean;
  /** A tela é um formulário: true quando ele aparece, e o título recebe o foco. */
  foco?: boolean;
  /** Ao lado do título no computador, abaixo dele no celular. */
  lado?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="casca print:block print:pb-0">
      <title>{titulo === NOME_APP ? titulo : `${titulo} · ${NOME_APP}`}</title>
      <Menu travado={!menu} />
      <main className={`principal ${larga ? "max-w-[1420px]" : "max-w-3xl"}`}>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            {voltar && (
              <Link href={voltar} className="inline-flex min-h-11 items-center gap-1.5 underline underline-offset-3">
                <Icone nome="voltar" />
                Voltar ao início
              </Link>
            )}
            <h1 ref={foco ? focar : undefined} tabIndex={foco ? -1 : undefined} className="text-[clamp(27px,3.4vw,40px)] leading-[1.12] font-semibold tracking-[-0.025em] tabular-nums">{titulo}</h1>
            {subtitulo && <p className="text-suave">{subtitulo}</p>}
          </div>
          {lado}
        </div>
        {children}
      </main>
    </div>
  );
}

/** Situação com ícone e texto. Sem children, usa o rótulo da própria situação. */
export function Selo({ tipo, children }: { tipo: Status | "fora" | "atencao"; children?: React.ReactNode }) {
  const rotulo =
    tipo === "fora" ? SITUACOES.fora_de_uso
    : tipo === "atencao" ? ROTULOS_INSPECAO.atencao
    : ROTULOS_STATUS[tipo].replace("⚠ ", ""); // o ícone já faz esse papel
  return (
    <span className="selo" data-tipo={tipo}>
      <Icone nome={tipo} />
      {children ?? rotulo}
    </span>
  );
}

/** Marcas que se somam à situação de vencimento. */
export function Marcas({ extintor: x, hoje }: { extintor: Extintor; hoje: string }) {
  const emUso = x.situacao !== "fora_de_uso";
  const marcas: [NomeIcone, string][] = [];
  if (x.situacao === "em_manutencao") marcas.push(["em_manutencao", SITUACOES.em_manutencao]);
  if (emUso && x.datasParaRevisar) marcas.push(["datas_alteradas", "Datas para revisar"]);
  if (inspecaoPendente(x, new Date(`${hoje}T12:00`))) marcas.push(["inspecao_pendente", "Inspeção pendente"]);
  if (marcas.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-sm font-semibold">
      {marcas.map(([icone, texto]) => (
        <span key={icone} className="inline-flex items-center gap-1"><Icone nome={icone} />{texto}</span>
      ))}
    </span>
  );
}

/** Carregando ou erro de uma ou mais leituras. null quando todas estão prontas. */
export function espera(...leituras: Leitura<unknown>[]) {
  const erro = leituras.find((l) => l.erro)?.erro;
  if (erro)
    return (
      <>
        <p role="alert" className="text-erro">{erro}</p>
        <button type="button" className="botao self-start" onClick={() => window.location.reload()}>Tentar de novo</button>
      </>
    );
  if (leituras.some((l) => l.carregando))
    return <p role="status">Carregando... Se demorar, confira a internet.</p>;
  return null;
}

export function AvisoCache({ leitura }: { leitura: Leitura<unknown> }) {
  if (!leitura.doCache) return null;
  return <p role="status">Aguardando o servidor: os dados podem estar incompletos ou desatualizados.</p>;
}

export function useLocais() {
  const leitura = useColecao<Local>("locais");
  const dados = [...leitura.dados].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  return { ...leitura, dados, nomes: new Map(dados.map((l) => [l.id, l.nome])) };
}

export function useConfig() {
  const leitura = useDocumento<Partial<ConfigApp>>("config/app");
  return {
    ...leitura,
    nomesEquipe: leitura.dados?.nomesEquipe ?? [],
    diasAviso: lerDiasAviso(leitura.dados?.diasAviso),
  };
}

/** O dia do aparelho, lido a cada desenho. A tela redesenha quando o dia vira ou volta a ser vista. */
export function useHoje() {
  const [, setHoje] = useState(() => dataLocal());
  useEffect(() => {
    const atualizar = () => setHoje(dataLocal());
    const relogio = setInterval(atualizar, 60_000);
    window.addEventListener("focus", atualizar);
    document.addEventListener("visibilitychange", atualizar);
    return () => {
      clearInterval(relogio);
      window.removeEventListener("focus", atualizar);
      document.removeEventListener("visibilitychange", atualizar);
    };
  }, []);
  return dataLocal();
}

/** Para uma gravação que termina depois de a pessoa sair da tela não a levar de volta. */
export function useMontado() {
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);
  return montado;
}

/** Uma gravação por vez; o erro fica guardado e o formulário não é tocado. */
export function useEnvio() {
  const trava = useRef(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<unknown>(null);

  /** A ação devolve true quando a tela vai mudar, para o botão continuar travado. */
  async function enviar(acao: () => Promise<boolean | void>) {
    if (trava.current) return;
    trava.current = true;
    setEnviando(true);
    setErro(null);
    try {
      // Sem internet, gravações simples ficam esperando para sempre em vez de falhar.
      if (!navigator.onLine) throw { code: "unavailable" };
      if (await acao()) return;
    } catch (e) {
      setErro(e);
    }
    trava.current = false;
    setEnviando(false);
  }

  return { enviando, erro, enviar, limparErro: () => setErro(null) };
}

export function MensagemErro({ erro }: { erro: unknown }) {
  if (!erro) return null;
  return (
    <p role="alert" className="font-semibold text-erro">
      {mensagemErro(erro)}
    </p>
  );
}

export function ListaValores({ valores, locais }: { valores: Partial<CamposExtintor>; locais: ReadonlyMap<string, string> }) {
  return (
    <ul className="list-disc pl-5">
      {(Object.keys(valores) as CampoExtintor[]).map((c) => (
        <li key={c}>
          {CAMPOS_EXTINTOR[c]}: {mostrarValor(c, valores[c], locais)}
        </li>
      ))}
    </ul>
  );
}
