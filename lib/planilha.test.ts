import assert from "node:assert/strict";
import { test } from "node:test";
import { utils, write } from "xlsx";
import { COLUNAS, LINHAS_MAXIMO, lerPlanilha, TAMANHO_MAXIMO } from "./planilha.ts";
import { ErroDados } from "./validar.ts";

const CABECALHO = Object.values(COLUNAS);
// 46600 é 01/08/2027 no Excel.
const LINHA = [1, "Base A", "Pátio", "ABC", "08KG", 123, "S/I", "X1", 46600, null, "Apto", "Ana", "Carreta"];

const bytes = (t: string) => new TextEncoder().encode(t).buffer as ArrayBuffer;
function xlsx(linhas: unknown[][]): ArrayBuffer {
  const ws = utils.aoa_to_sheet(linhas);
  for (const c of Object.keys(ws)) if (ws[c].v === 46600) ws[c].z = "mmm-yy";
  const wb = utils.book_new();
  utils.book_append_sheet(wb, ws, "Um");
  utils.book_append_sheet(wb, utils.aoa_to_sheet([["outra"]]), "Dois");
  return write(wb, { type: "array", bookType: "xlsx" });
}
const recusa = (dados: ArrayBuffer, texto: RegExp) =>
  assert.throws(() => lerPlanilha(dados), (e) => e instanceof ErroDados && e.motivo === "invalido" && texto.test(e.message));

test("xlsx: título antes do cabeçalho, número da linha e linhas em branco", () => {
  const r = lerPlanilha(xlsx([["TÍTULO"], CABECALHO, LINHA, [], [2, ...LINHA.slice(1)]]));
  assert.deepEqual(r.map((l) => [l.linha, l.numero]), [[3, 1], [5, 2]]);
  assert.equal(r[0].patrimonio, 123);
  assert.equal(r[0].testeHidrostatico, null);
  assert.equal(r[0].referencia, "Carreta");
});

test("a data não muda de dia em nenhum fuso", () => {
  const antes = process.env.TZ;
  try {
    for (const [tz, minutos] of [["America/Sao_Paulo", 180], ["UTC", 0], ["Asia/Tokyo", -540]] as const) {
      process.env.TZ = tz;
      assert.equal(new Date(2027, 7, 1).getTimezoneOffset(), minutos, "o fuso do teste não foi aplicado");
      assert.equal(lerPlanilha(xlsx([CABECALHO, LINHA]))[0].recarga, "2027-08-01", tz);
    }
  } finally {
    if (antes === undefined) delete process.env.TZ;
    else process.env.TZ = antes;
  }
});

test("cabeçalho em outra linha, ordem, acento, maiúscula e espaços", () => {
  const nomes = CABECALHO.map((c) => ` ${c.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replaceAll(" ", "  ")} `);
  const r = lerPlanilha(xlsx([["a"], [], ["b"], [...nomes].reverse(), [...LINHA].reverse()]));
  assert.deepEqual([r[0].linha, r[0].numero, r[0].setor, r[0].recarga], [5, 1, "Pátio", "2027-08-01"]);
});

test("coluna obrigatória ausente é citada; a do responsável é opcional", () => {
  const sem = (nome: string) => [CABECALHO, LINHA].map((l) => l.filter((_, i) => CABECALHO[i] !== nome));
  recusa(xlsx(sem(COLUNAS.recarga)), /Colunas não encontradas.*: Prox\. 2° nivel\.$/);
  assert.equal(lerPlanilha(xlsx(sem(COLUNAS.responsavel)))[0].responsavel, null);
});

test("csv: separadores, UTF-8 com e sem BOM, Windows-1252, aspas e zeros à esquerda", () => {
  const linha = ["041", "Base A", "Pátio", "BC", "12KG", "007", "S/I", '"a;b,c"', "01/08/2027", "", "Apto", "Ana", "Portão"];
  for (const sep of [";", ","]) {
    const t = ["TÍTULO", CABECALHO.join(sep), linha.join(sep)].join("\r\n");
    // Em Windows-1252, cada caractere usado aqui vale um byte com o mesmo código do Unicode.
    const latin = Uint8Array.from(t, (c) => c.charCodeAt(0)).buffer;
    for (const dados of [bytes(t), bytes("\uFEFF" + t), latin]) {
      const [l] = lerPlanilha(dados);
      assert.deepEqual(
        [l.linha, l.numero, l.setor, l.patrimonio, l.selo, l.recarga, l.referencia],
        [3, "041", "Pátio", "007", "a;b,c", "01/08/2027", "Portão"],
      );
    }
  }
});

test("arquivos que não servem", () => {
  recusa(new ArrayBuffer(0), /vazio/);
  recusa(new ArrayBuffer(TAMANHO_MAXIMO + 1), /5 MB/);
  recusa(xlsx([CABECALHO, LINHA]).slice(0, 900), /Não foi possível ler/);
  recusa(Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0).buffer, /\.xls antigo/);
  recusa(bytes("qualquer texto"), /Colunas não encontradas/);
  recusa(xlsx([CABECALHO]), /não tem linhas/);
});

test("limite de linhas", () => {
  const csv = (n: number) => bytes([CABECALHO.join(";"), ...Array(n).fill("1;a")].join("\n"));
  assert.equal(lerPlanilha(csv(LINHAS_MAXIMO)).length, LINHAS_MAXIMO);
  recusa(csv(LINHAS_MAXIMO + 100), /5000 linhas/);
});
