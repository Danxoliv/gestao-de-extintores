"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Icone, type NomeIcone } from "./icone";
import { useSessao } from "./sessao";

type Item = { href: string; texto: string; icone: NomeIcone; curto?: string };

const INICIO: Item = { href: "/", texto: "Início", icone: "inicio" };
const NOVO: Item = { href: "/extintores/novo", texto: "Novo extintor", icone: "novo", curto: "Novo" };
const LOCAIS: Item = { href: "/locais", texto: "Locais", icone: "locais" };
const OUTROS: Item[] = [
  { href: "/etiquetas", texto: "Etiquetas", icone: "etiquetas" },
  { href: "/importar", texto: "Importar planilha", icone: "importar" },
];
const CONFIGURACAO: Item = { href: "/configuracao", texto: "Configuração", icone: "config" };

function Logo() {
  return (
    <Link className="logo" href="/">
      <i><Icone nome="extintor" /></i>Extintores
    </Link>
  );
}

/** Menu lateral no computador e barra de baixo no celular. Travado: não recebe toque nem foco (some no celular). */
export function Menu({ travado }: { travado: boolean }) {
  const caminho = usePathname();
  const { role, sair } = useSessao();
  const mais = useRef<HTMLDetailsElement>(null);
  const outros = role === "admin" ? [...OUTROS, CONFIGURACAO] : OUTROS;

  useEffect(() => {
    const resumo = () => mais.current!.querySelector("summary")!;
    // Fecha ao tocar fora e também ao escolher um item.
    const clicar = (e: MouseEvent) => {
      if (mais.current?.open && !resumo().contains(e.target as Node)) mais.current.open = false;
    };
    const teclar = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !mais.current?.open) return;
      mais.current.open = false;
      resumo().focus();
    };
    document.addEventListener("click", clicar);
    document.addEventListener("keydown", teclar);
    return () => {
      document.removeEventListener("click", clicar);
      document.removeEventListener("keydown", teclar);
    };
  }, []);

  const link = ({ href, texto, icone, curto }: Item, className?: string) => (
    <Link key={href} href={href} className={className} aria-current={caminho === href ? "page" : undefined} aria-label={curto && !className ? texto : undefined}>
      <Icone nome={icone} />
      {className ? texto : (curto ?? texto)}
    </Link>
  );
  const botaoSair = (className: string) => (
    <button
      type="button"
      className={className}
      onClick={() => {
        // Fora do início pode haver um formulário preenchido, e sair fecha a tela sem perguntar.
        if (caminho === "/" || window.confirm("Sair do app? O que não foi salvo será perdido.")) sair();
      }}
    >
      <Icone nome="sair" />
      Sair
    </button>
  );

  return (
    <>
      <div className="px-4 pt-2.5 lg:hidden print:hidden" inert={travado}><Logo /></div>
      <nav className="lateral print:hidden" aria-label="Menu principal" inert={travado}>
        <div className="mb-5 px-1.5"><Logo /></div>
        {[INICIO, NOVO, LOCAIS, ...outros].map((i) => link(i, "item"))}
        {botaoSair("item mt-auto")}
      </nav>
      <nav className="baixo print:hidden" aria-label="Menu" inert={travado}>
        {link(INICIO)}
        <Link
          href="/#numero"
          onClick={(e) => {
            const campo = document.getElementById("numero");
            if (!campo) return; // em outra tela: o início foca o campo ao abrir
            e.preventDefault();
            campo.focus();
          }}
        >
          <Icone nome="busca" />
          Buscar nº
        </Link>
        {link(NOVO)}
        {link(LOCAIS)}
        <details ref={mais} className="relative">
          <summary><Icone nome="mais" />Mais</summary>
          <div className="mais">
            {outros.map((i) => link(i, "item"))}
            {botaoSair("item")}
          </div>
        </details>
      </nav>
    </>
  );
}
