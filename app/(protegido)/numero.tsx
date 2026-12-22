"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { normalizarCodigo } from "@/lib/codigo";
import { comErro, ErroCampo } from "./erros";

/** Número da etiqueta para abrir a ficha. No início e quando o código não existe. */
export function CampoNumero({ inicial = "", consulta }: {
  inicial?: string;
  /** Filtros da lista, que seguem no endereço da ficha. */
  consulta: string;
}) {
  const router = useRouter();
  const [numero, setNumero] = useState(inicial);
  const [invalido, setInvalido] = useState(false);
  const erro = invalido && "Número inválido. Digite o número da etiqueta, como 041.";

  function abrir(e: React.FormEvent) {
    e.preventDefault();
    const codigo = normalizarCodigo(numero);
    setInvalido(!codigo);
    if (codigo) router.push(`/e/${codigo}${consulta}`);
  }

  return (
    <form onSubmit={abrir} className="cartao p-3.5 lg:shrink-0 lg:rounded-[34px] lg:py-2 lg:pr-2 lg:pl-5">
      <div className="lg:flex lg:items-center lg:gap-3">
        <label htmlFor="numero" className="font-semibold lg:max-w-20 lg:text-[15px] lg:leading-tight">Número do extintor</label>
        <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] gap-2 lg:mt-0 lg:grid-cols-[130px_auto]">
          <input
            id="numero"
            className="campo mt-0 min-h-13 rounded-full text-[22px] font-bold"
            inputMode="numeric"
            autoComplete="off"
            value={numero}
            onChange={(e) => {
              setNumero(e.target.value);
              setInvalido(false);
            }}
            {...comErro("numero", erro)}
          />
          <button className="botao whitespace-nowrap">Abrir ficha</button>
        </div>
      </div>
      <div className="lg:max-w-sm"><ErroCampo nome="numero" erro={erro} /></div>
    </form>
  );
}
