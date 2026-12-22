import type { Timestamp } from "firebase/firestore";

// Listas de valores aceitos por firestore.rules, com o texto mostrado na tela.
export const TIPOS_LOCAL = { ponto: "Ponto fixo", veiculo: "Veículo" } as const;
export const TIPOS_EXTINTOR = {
  agua: "Água",
  espuma: "Espuma mecânica",
  pqs_bc: "Pó químico BC",
  pqs_abc: "Pó químico ABC",
  co2: "CO2",
  classe_d: "Classe D",
  classe_k: "Classe K",
  outro: "Outro",
} as const;
export const SITUACOES = { ativo: "Ativo", em_manutencao: "Em manutenção", fora_de_uso: "Fora de uso" } as const;
/** Textos da planilha exportada. Na tela, use ROTULOS_INSPECAO. */
export const SITUACOES_INSPECAO = { ok: "OK", atencao: "Atenção" } as const;
export const ROTULOS_INSPECAO = { ok: "OK", atencao: "Com problema" } as const;
/** Itens da inspeção mensal. Na tela, use rotuloItem: em CO2, "pressao" é o peso. */
export const ITENS_CHECKLIST = {
  lacre: "Lacre inteiro",
  pressao: "Ponteiro do manômetro na faixa verde",
  partes: "Mangueira, pino e bico sem dano",
  cilindro: "Cilindro sem corrosão ou amassado",
  instrucoes: "Quadro de instruções legível",
  sinalizacao: "Sinalizado e desobstruído",
} as const;
export const RESPOSTAS = { ok: "OK", problema: "Problema", nao_se_aplica: "Não se aplica" } as const;
export const ORIGENS = { inspecao: "Inspeção", edicao: "Edição", manutencao: "Manutenção" } as const;

export const TIPOS_MANUTENCAO = {
  nivel1: "Manutenção de 1º nível",
  nivel2_recarga: "Recarga (2º nível)",
  nivel3_teste_hidrostatico: "Teste hidrostático (3º nível)",
  substituicao: "Substituição",
} as const;

export type TipoLocal = keyof typeof TIPOS_LOCAL;
export type TipoExtintor = keyof typeof TIPOS_EXTINTOR;
export type Situacao = keyof typeof SITUACOES;
export type SituacaoInspecao = keyof typeof SITUACOES_INSPECAO;
export type Origem = keyof typeof ORIGENS;
export type TipoManutencao = keyof typeof TIPOS_MANUTENCAO;
export type ItemChecklist = keyof typeof ITENS_CHECKLIST;
export type Resposta = keyof typeof RESPOSTAS;
export type Checklist = Record<ItemChecklist, Resposta>;

/** O id do documento não faz parte dos dados. */
export type Local = {
  nome: string;
  tipo: TipoLocal;
  unidade?: string | null;
  setor?: string | null;
  observacao?: string | null;
};

/** Campos que a equipe edita. Toda mudança neles gera histórico. */
export type CamposExtintor = {
  localId: string;
  localDescricao?: string | null;
  tipo: TipoExtintor;
  capacidadeExtintora?: string | null;
  carga?: number | null;
  unidade?: string | null;
  patrimonio?: string | null;
  fabricante?: string | null;
  numeroCilindro?: string | null;
  anoFabricacao?: number | null;
  seloInmetro?: string | null;
  /** Datas de validade: 'YYYY-MM-DD'. */
  ultimaRecarga?: string | null;
  proximaRecarga?: string | null;
  ultimoTesteHidrostatico?: string | null;
  proximoTesteHidrostatico?: string | null;
  situacao: Situacao;
};
export type CampoExtintor = keyof CamposExtintor;

/** Lista explícita do que pode ser editado, com o nome mostrado na tela e no histórico. */
export const CAMPOS_EXTINTOR: Record<CampoExtintor, string> = {
  localId: "Local",
  localDescricao: "Descrição do local",
  tipo: "Tipo",
  capacidadeExtintora: "Capacidade extintora",
  carga: "Carga",
  unidade: "Unidade da carga",
  patrimonio: "Patrimônio",
  fabricante: "Fabricante",
  numeroCilindro: "Número do cilindro",
  anoFabricacao: "Ano de fabricação",
  seloInmetro: "Selo Inmetro",
  ultimaRecarga: "Última recarga",
  proximaRecarga: "Próxima recarga",
  ultimoTesteHidrostatico: "Último teste hidrostático",
  proximoTesteHidrostatico: "Próximo teste hidrostático",
  situacao: "Situação",
};

export type Extintor = CamposExtintor & {
  codigo: string;
  ultimaInspecao?: Timestamp | null;
  situacaoInspecao?: SituacaoInspecao | null;
  datasParaRevisar?: boolean;
  ultimaInspecaoId?: string | null;
  ultimoHistoricoId?: string | null;
  /** Os momentos ficam null no onSnapshot até o servidor confirmar a gravação. */
  criadoEm: Timestamp | null;
  atualizadoEm?: Timestamp | null;
  /** uid do login. */
  atualizadoPor?: string | null;
};

export type Valor = string | number | null;
export type Alteracao = { campo: CampoExtintor; valorAntigo: Valor; valorNovo: Valor };
export type Historico = {
  data: Timestamp | null;
  /** uid do login. Ausente nos itens antigos. */
  uid?: string;
  /** Nome escolhido na lista da equipe. */
  alteradoPor: string;
  origem: Origem;
  alteracoes: Alteracao[];
};

export type CampoData = "ultimaRecarga" | "proximaRecarga" | "ultimoTesteHidrostatico" | "proximoTesteHidrostatico";
export type Datas = Partial<Record<CampoData, string | null>>;

/** Documento de extintores/{codigo}/inspecoes. Nunca é editado. */
export type Inspecao = {
  data: Timestamp | null;
  /** uid do login. */
  uid: string;
  /** Nome escolhido na lista da equipe. */
  inspecionadoPor: string;
  checklist: Checklist;
  /** "atencao" se algum item tiver problema. */
  resultado: SituacaoInspecao;
  observacao: string | null;
  /** Só os campos que mudaram: valores novos e os que valiam antes. Null se nenhuma data mudou. */
  datasAlteradas: Datas | null;
  datasAnteriores: Datas | null;
};

/** Documento de extintores/{codigo}/manutencoes. Nunca é editado. */
export type Manutencao = {
  /** Momento do registro, do servidor. O dia do serviço é dataServico. */
  data: Timestamp | null;
  /** uid do login. */
  uid: string;
  /** Nome escolhido na lista da equipe. */
  registradoPor: string;
  tipo: TipoManutencao;
  /** 'YYYY-MM-DD'. */
  dataServico: string;
  /** Próxima recarga ou próximo teste, conforme o tipo. Null em nivel1 e substituicao. */
  proximaData: string | null;
  /** Só no teste hidrostático com recarga junto. */
  proximaRecarga: string | null;
  empresa: string | null;
  numeroOS: string | null;
  observacao: string | null;
  /** Só em substituicao: código do cilindro que entrou no lugar. */
  novoCodigo: string | null;
};

export type ConfigApp = {
  nomeApp: string | null;
  logoUrl: string | null;
  nomesEquipe: string[];
  diasAviso: number;
};
