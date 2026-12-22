// O Next roda este arquivo antes de iniciar o roteador. É o único ponto garantido para ouvir o Voltar do navegador
// antes dele: no evento popstate a ordem é a de registro. Um formulário preenchido (useProtecao) cancela
// "antes-de-voltar" e o roteador não sai da tela.
window.addEventListener("popstate", (e) => {
  if (!window.dispatchEvent(new Event("antes-de-voltar", { cancelable: true }))) e.stopImmediatePropagation();
}, true);
