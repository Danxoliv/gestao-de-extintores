"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

// Fora do componente: a referência não muda, então só foca quando o elemento aparece.
export const focar = (el: HTMLElement | null) => el?.focus();

/** Posição no histórico da aba. undefined em navegador sem a Navigation API. */
const posicao = () =>
  (window as { navigation?: { currentEntry: { index: number } | null } }).navigation?.currentEntry?.index;

/**
 * Pergunta antes de perder o que foi preenchido: Cancelar, links do app, botões com data-abre (abrem outro
 * formulário no lugar deste), Voltar do navegador e fechamento da página.
 * Enquanto `perguntando`, esconda o formulário com `hidden`, sem desmontar, e mostre <Descartar>.
 */
export function useProtecao(sujo: boolean, onFechar: () => void = () => {}) {
  const router = useRouter();
  /** O que fazer se a pessoa descartar. null: ninguém tentou sair. */
  const [saida, setSaida] = useState<{ sair: () => void; daTela: boolean } | null>(null);
  /** Botão que recebe o foco ao continuar preenchendo. */
  const botao = useRef<HTMLButtonElement>(null);
  const livre = useRef(false);
  const fechar = useRef(onFechar);
  useEffect(() => {
    fechar.current = onFechar;
  });

  useEffect(() => {
    if (!sujo) return;
    livre.current = false;
    const perguntar = (sair: () => void, daTela = true) => setSaida({ sair, daTela });

    const avisar = (e: BeforeUnloadEvent) => {
      if (!livre.current) e.preventDefault();
    };
    // Na captura, antes do Link do Next, que desiste se o clique já foi cancelado, e do onClick do React.
    const clicar = (e: MouseEvent) => {
      if (livre.current || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const alvo = (e.target as Element).closest<HTMLElement>("a[href], button[data-abre]");
      if (!alvo) return;
      if (alvo instanceof HTMLAnchorElement) {
        if (alvo.target === "_blank" || alvo.origin !== window.location.origin) return;
        const destino = alvo.pathname + alvo.search;
        perguntar(() => router.push(destino));
      } else {
        perguntar(() => {
          fechar.current();
          alvo.click();
        }, false);
      }
      e.preventDefault();
      e.stopPropagation();
    };

    // Vem de instrumentation-client.ts. O navegador já voltou quando avisa: a página retorna à posição do
    // formulário, sem criar entrada no histórico, e o roteador do Next não fica sabendo.
    const aqui = posicao();
    let retornando = false;
    const navegar = (e: Event) => {
      if (livre.current) return;
      e.preventDefault();
      const agora = posicao();
      // shortcut: sem a posição, supõe um passo para trás, que é o botão Voltar; pular várias telas de uma vez erra o
      // endereço. Rever se alguém usar navegador sem a Navigation API e reclamar.
      const passos = aqui !== undefined && agora !== undefined ? aqui - agora : retornando ? 0 : 1;
      retornando = passos !== 0;
      if (!retornando) return;
      window.history.go(passos);
      perguntar(() => window.history.go(-passos));
    };

    window.addEventListener("beforeunload", avisar);
    document.addEventListener("click", clicar, true);
    window.addEventListener("antes-de-voltar", navegar);
    return () => {
      window.removeEventListener("beforeunload", avisar);
      document.removeEventListener("click", clicar, true);
      window.removeEventListener("antes-de-voltar", navegar);
      // Salvou enquanto a pergunta estava na tela: ela não pode reaparecer na próxima alteração.
      setSaida(null);
    };
  }, [sujo, router]);

  return {
    botao,
    perguntando: !!saida,
    /** Descartar leva a outra tela, em vez de só fechar o formulário. */
    saiDaTela: !!saida?.daTela,
    cancelar: () => (sujo ? setSaida({ sair: onFechar, daTela: false }) : onFechar()),
    voltar() {
      flushSync(() => setSaida(null));
      botao.current?.focus();
    },
    descartar() {
      livre.current = true;
      saida?.sair();
    },
  };
}

export function Descartar({ protecao, enviando }: { protecao: Pick<ReturnType<typeof useProtecao>, "voltar" | "descartar" | "saiDaTela">; enviando: boolean }) {
  // Sem internet a gravação pode nunca terminar: sair da tela continua possível.
  const gravando = enviando && protecao.saiDaTela;
  return (
    <div className="cartao flex max-w-2xl flex-col gap-3 border-2 border-foreground">
      <h3 ref={focar} tabIndex={-1} className="text-lg font-bold">Descartar o que você preencheu?</h3>
      {gravando && <p role="status">Ainda está salvando. Se você sair agora, o salvamento pode terminar ou não: confira depois.</p>}
      <button type="button" className="botao" onClick={protecao.voltar}>Continuar preenchendo</button>
      <button type="button" className="botao-2" disabled={enviando && !gravando} onClick={protecao.descartar}>{gravando ? "Sair mesmo assim" : "Descartar"}</button>
    </div>
  );
}
