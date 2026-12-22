"use client"; // Barreiras de erro precisam ser componentes de cliente.

import Link from "next/link";
import { useEffect } from "react";
import { Marca } from "./icone";

export default function Erro({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="tela">
      <Marca />
      <div className="cartao flex flex-col gap-4">
        <h1 className="text-2xl font-bold">Algo deu errado</h1>
        <p role="alert">Não foi possível mostrar esta tela. Se continuar, avise o administrador.</p>
        <button type="button" className="botao" onClick={() => retry()}>Tentar de novo</button>
        <Link className="botao-2" href="/">Voltar ao início</Link>
      </div>
    </main>
  );
}
