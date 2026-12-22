"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { erroNativo } from "@/lib/formato";

type Textos = Record<string, string | false | undefined>;

/**
 * Erros nos próprios campos, no lugar do balão do navegador: use em <form noValidate>. As regras continuam sendo os
 * atributos de cada campo (required, max, tipo). Todo campo com regra precisa de `name`.
 */
export function useErros() {
  const [erros, setErros] = useState<Textos>({});
  const ultimo = useRef<HTMLFormElement>(null);

  /** Mostra os erros e leva o foco ao primeiro campo com erro. */
  function mostrar(novos: Textos) {
    // Antes do foco, para o leitor de tela já encontrar a descrição do erro.
    flushSync(() => setErros(novos));
    const campos = [...(ultimo.current?.elements ?? [])] as HTMLInputElement[];
    campos.find((el) => novos[el.name])?.focus();
  }

  return {
    de: (nome: string) => erros[nome],
    mostrar,
    /** true se pode enviar. `outros`: erros que os atributos do campo não pegam, pelo nome dele. */
    conferir(form: HTMLFormElement, outros: Textos = {}) {
      ultimo.current = form;
      const novos: Textos = {};
      for (const el of [...form.elements] as (HTMLInputElement | HTMLSelectElement)[]) {
        // Na lista, a primeira opção já diz o que falta: "Escolha o local".
        const erro =
          el instanceof HTMLSelectElement && el.validity.valueMissing ? `${el.options[0].text}.`
          : (el.willValidate && erroNativo(el)) || outros[el.name];
        if (erro) novos[el.name] ??= erro;
      }
      mostrar(novos);
      return Object.keys(novos).length === 0;
    },
    /** No onChange do formulário: o erro sai do campo que a pessoa está corrigindo. */
    limpar(e: React.FormEvent<HTMLFormElement>) {
      const { name } = e.target as HTMLInputElement;
      if (erros[name]) setErros({ ...erros, [name]: undefined });
    },
  };
}
export type Erros = ReturnType<typeof useErros>;

/** Só um formulário fica aberto por vez, então o nome do campo basta para o id. */
export const comErro = (nome: string, erro: string | boolean | undefined) => ({
  "aria-invalid": !!erro,
  "aria-describedby": erro ? `erro-${nome}` : undefined,
});

export function ErroCampo({ nome, erro }: { nome: string; erro: string | false | undefined }) {
  if (!erro) return null;
  return <p id={`erro-${nome}`} role="alert" className="mt-1 font-semibold text-erro">⚠ {erro}</p>;
}
