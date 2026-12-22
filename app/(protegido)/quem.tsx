"use client";

import Link from "next/link";
import { useState } from "react";
import { auth } from "@/lib/firebase";
import { espera, useConfig } from "./comum";
import { comErro, ErroCampo } from "./erros";
import { focar } from "./protecao";
import { useSessao } from "./sessao";

// O navegador pode recusar o armazenamento (janela anônima, por exemplo): o app só deixa de lembrar o nome.
function ler(chave: string) {
  try {
    return localStorage.getItem(chave) ?? "";
  } catch {
    return "";
  }
}

/** Quem está fazendo o serviço. Começa com o último nome que salvou algo neste aparelho, com esta conta. */
export function useQuem() {
  const config = useConfig();
  const [chave] = useState(() => `quem:${auth!.currentUser!.uid}`);
  const [lembrado] = useState(() => ler(chave));
  /** undefined enquanto a pessoa não mexe: vale o lembrado. */
  const [escolhido, setEscolhido] = useState<string>();
  const nome = escolhido ?? lembrado;
  /** Vazio se o nome não está mais na equipe. */
  const quem = config.nomesEquipe.includes(nome) ? nome : "";
  return {
    config, quem, setEscolhido,
    /** O nome lembrado não conta como alteração do formulário. */
    mudou: nome !== lembrado,
    /** Só depois de salvar com sucesso. */
    lembrar() {
      try {
        localStorage.setItem(chave, quem);
      } catch {}
    },
  };
}

/** "Inspecionando como Ana" com Trocar, ou a lista de nomes quando não há nome lembrado. */
export function CampoQuem({ de: { config, quem, mudou, setEscolhido }, verbo, erro }: {
  de: ReturnType<typeof useQuem>;
  /** "inspecionando", "trocando o local"... */
  verbo: string;
  erro?: string | false;
}) {
  const { role } = useSessao();
  const [trocando, setTrocando] = useState(false);
  const aguardando = espera(config);
  if (aguardando) return <div>{aguardando}<ErroCampo nome="quem" erro={erro} /></div>;
  if (config.nomesEquipe.length === 0)
    return (
      <div>
        <p role="alert">
          A lista de nomes da equipe está vazia.{" "}
          {role === "admin" ? (
            <Link href="/configuracao" className="underline">Preencha em Configuração.</Link>
          ) : (
            "Peça ao administrador para preencher em Configuração."
          )}
        </p>
        <ErroCampo nome="quem" erro={erro} />
      </div>
    );
  if (quem && !mudou && !trocando)
    return (
      <div className="bloco flex items-center justify-between gap-3">
        <p className="min-w-0">
          {verbo[0].toUpperCase() + verbo.slice(1)} como <strong className="block text-lg">{quem}</strong>
        </p>
        <button type="button" className="botao-2" aria-label={`Trocar quem está ${verbo}`} onClick={() => setTrocando(true)}>Trocar</button>
      </div>
    );
  return (
    <div>
      <label>
        Quem está {verbo}
        <select ref={trocando ? focar : undefined} name="quem" {...comErro("quem", erro)} className="campo" required value={quem} onChange={(e) => setEscolhido(e.target.value)}>
          <option value="">Escolha o nome</option>
          {config.nomesEquipe.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <ErroCampo nome="quem" erro={erro} />
    </div>
  );
}
