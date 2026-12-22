// Carregue com import() na tela: a biblioteca de planilhas é grande.
import { read, SSF, utils, type WorkBook } from "xlsx";
import { ErroDados } from "./validar.ts";

export const COLUNAS = {
  numero: "Nº",
  unidade: "TAG / Localização",
  setor: "Área/Setor",
  tipo: "Tipo de Extintor",
  capacidade: "Capacidade",
  patrimonio: "Nº Patrimônio",
  serie: "Nº de Série",
  selo: "Selo inmetro",
  recarga: "Prox. 2° nivel",
  testeHidrostatico: "Prox. 3° Nível",
  condicao: "Condição",
  responsavel: "Responsável pela Inspeção",
  referencia: "Ponto de referência",
} as const;
export type Coluna = keyof typeof COLUNAS;

/** `linha` é o número da linha na planilha. Células de data chegam como 'YYYY-MM-DD'. */
export type LinhaBruta = Record<Coluna, string | number | null> & { linha: number };

export const TAMANHO_MAXIMO = 5 * 1024 * 1024;
export const LINHAS_MAXIMO = 5000;
const LINHAS_ATE_CABECALHO = 20;

const invalido = (mensagem: string) => new ErroDados("invalido", mensagem);

/** Sem acento, maiúscula, pontuação e º/°: "Próx. 2º  Nível" e "Prox. 2° nivel" ficam iguais. */
const chave = (v: unknown) =>
  String(v ?? "").replace(/[º°]/g, "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();

function abrir(dados: ArrayBuffer): WorkBook {
  // Uma linha além do limite, para saber que ele foi ultrapassado.
  const opcoes = { sheetRows: LINHAS_ATE_CABECALHO + LINHAS_MAXIMO + 1 };
  const [a, b] = new Uint8Array(dados);
  if (a === 0x50 && b === 0x4b) return read(dados, { ...opcoes, cellNF: true });
  if (a === 0xd0 && b === 0xcf) throw invalido("Arquivo .xls antigo ou com senha. Salve como .xlsx sem senha.");
  let texto: string;
  try {
    texto = new TextDecoder("utf-8", { fatal: true }).decode(dados);
  } catch {
    texto = new TextDecoder("windows-1252").decode(dados);
  }
  return read(texto, { ...opcoes, type: "string", raw: true });
}

/** Lê a primeira aba de um .xlsx ou um .csv. Lança ErroDados "invalido" se o arquivo não servir. */
export function lerPlanilha(dados: ArrayBuffer): LinhaBruta[] {
  if (dados.byteLength === 0) throw invalido("O arquivo está vazio.");
  if (dados.byteLength > TAMANHO_MAXIMO) throw invalido("Arquivo grande demais. O limite é 5 MB.");
  let wb: WorkBook;
  try {
    wb = abrir(dados);
  } catch (e) {
    if (e instanceof ErroDados) throw e;
    throw invalido("Não foi possível ler o arquivo. Envie um .xlsx ou .csv.");
  }
  const aba = wb.Sheets[wb.SheetNames[0]];
  if (!aba?.["!ref"]) throw invalido("A primeira aba da planilha está vazia.");
  const area = utils.decode_range(aba["!ref"]);
  const date1904 = !!wb.Workbook?.WBProps?.date1904;

  const celula = (r: number, c: number): string | number | null => {
    const cel = aba[utils.encode_cell({ r, c })];
    if (cel?.v === undefined || cel.v === null) return null;
    if (cel.t === "e") return cel.w ?? "#ERRO";
    if (cel.t !== "n") return String(cel.v);
    if (!cel.z || !SSF.is_date(String(cel.z))) return cel.v;
    // Direto do número de série, sem Date: o fuso não muda o dia.
    const d = SSF.parse_date_code(cel.v, { date1904 });
    return d ? `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}` : cel.v;
  };

  const nomes = Object.keys(COLUNAS) as Coluna[];
  let cabecalho = -1;
  let posicoes = new Map<Coluna, number>();
  for (let r = area.s.r; r <= Math.min(area.e.r, area.s.r + LINHAS_ATE_CABECALHO - 1); r++) {
    const achadas = new Map<Coluna, number>();
    for (let c = area.s.c; c <= area.e.c; c++) {
      const texto = chave(celula(r, c));
      const nome = nomes.find((n) => chave(COLUNAS[n]) === texto);
      if (nome && !achadas.has(nome)) achadas.set(nome, c);
    }
    if (achadas.size > posicoes.size) [cabecalho, posicoes] = [r, achadas];
  }
  // O responsável é só sugestão de nome. Sem qualquer outra coluna, dados se perderiam sem aviso.
  const faltam = nomes.filter((n) => n !== "responsavel" && !posicoes.has(n));
  if (faltam.length > 0)
    throw invalido(`Colunas não encontradas na primeira aba: ${faltam.map((n) => COLUNAS[n]).join(", ")}.`);

  const linhas: LinhaBruta[] = [];
  for (let r = cabecalho + 1; r <= area.e.r; r++) {
    const valores = nomes.map((n) => [n, posicoes.has(n) ? celula(r, posicoes.get(n)!) : null] as const);
    if (valores.every(([, v]) => v === null || String(v).trim() === "")) continue;
    linhas.push({ ...(Object.fromEntries(valores) as Record<Coluna, string | number | null>), linha: r + 1 });
  }
  if (linhas.length === 0) throw invalido("A planilha não tem linhas abaixo do cabeçalho.");
  if (linhas.length > LINHAS_MAXIMO) throw invalido(`Planilha grande demais. O limite é ${LINHAS_MAXIMO} linhas.`);
  return linhas;
}
