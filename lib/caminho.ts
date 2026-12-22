/** Devolve o caminho se for interno ao app; senão "/". Evita redirecionar para outro site. */
export function caminhoInterno(valor: unknown): string {
  if (
    typeof valor !== "string" ||
    !valor.startsWith("/") ||
    valor.startsWith("//") ||
    // barra invertida vira "/" no navegador; caracteres de controle são ignorados na URL
    /[\\\u0000-\u001f\u007f]/.test(valor)
  ) {
    return "/";
  }
  // "/.//outro.site" vira "//outro.site" depois de o navegador resolver os pontos.
  const url = new URL(valor, "http://x");
  if (url.origin !== "http://x" || url.pathname.startsWith("//")) return "/";
  return valor;
}
