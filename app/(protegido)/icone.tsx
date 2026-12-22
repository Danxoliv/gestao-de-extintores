const DESENHOS = {
  extintor: "M9 8h6a2 2 0 0 1 2 2v11H7V10a2 2 0 0 1 2-2zM10 8V5h4v3M14 5l5-2M10 5C7 5 5 7 5 11M7 14h10",
  vencido: "M12 3 2 20h20zM12 9v5M12 17v.5",
  vence_em_breve: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  em_dia: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l3 3 5-6",
  sem_data: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M10 13l4 4M14 13l-4 4",
  fora: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM6 6l12 12",
  inspecao_pendente: "M6 5h12v16H6zM9 3h6v4H9zM9 12h6M9 16h4",
  atencao: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v6M12 16v.5",
  datas_alteradas: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15h6M13 13l2 2-2 2",
  em_manutencao: "M14 7a4 4 0 0 1 5-4l-2 3 2 2 3-2a4 4 0 0 1-5 5l-9 9-3-3z",
  veiculos: "M2 6h12v11H2zM14 10h4l4 4v3h-8M7 17a2 2 0 1 0 .1 0M18 17a2 2 0 1 0 .1 0",
  inicio: "M3 11 12 4l9 7M6 10v10h12V10",
  novo: "M12 5v14M5 12h14",
  locais: "M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  etiquetas: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 20h2",
  importar: "M12 16V5M8 9l4-4 4 4M4 20h16",
  exportar: "M12 4v11M8 11l4 4 4-4M4 20h16",
  ordenar: "M8 10l4-4 4 4M8 14l4 4 4-4",
  sobe: "M12 19V5M6 11l6-6 6 6",
  desce: "M12 5v14M6 13l6 6 6-6",
  config: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  sair: "M10 4H4v16h6M14 8l4 4-4 4M8 12h10",
  mais: "M5 12h.1M12 12h.1M19 12h.1",
  busca: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5",
  seta: "M6 9l6 6 6-6",
  fechar: "M6 6l12 12M18 6 6 18",
  voltar: "M14 6l-6 6 6 6",
  lixeira: "M5 7h14M9 7V4h6v3M7 7l1 14h8l1-14M10 11v6M14 11v6",
};
export type NomeIcone = keyof typeof DESENHOS;

export const NOME_APP = "Controle de Extintores";

/** Marca das telas sem menu: login, carregando e erro. Leva o título da aba delas. */
export function Marca() {
  return (
    <p className="logo self-center">
      <title>{NOME_APP}</title>
      <i><Icone nome="extintor" /></i>Extintores
    </p>
  );
}

/** Enfeite: o texto ao lado é que informa. O tamanho acompanha o da letra. */
export function Icone({ nome }: { nome: NomeIcone }) {
  return (
    <svg className="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={DESENHOS[nome]} />
    </svg>
  );
}
