import { createContext, useContext } from "react";

export type Role = "admin" | "tecnico";

export const SessaoContext = createContext<{ role: Role; sair: () => void } | null>(null);

export function useSessao() {
  const sessao = useContext(SessaoContext);
  if (!sessao) throw new Error("useSessao só funciona em páginas protegidas");
  return sessao;
}
