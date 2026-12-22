import assert from "node:assert/strict";
import { test } from "node:test";
import { read, utils, write, type WorkBook } from "xlsx";
import { montarPlanilha } from "./exportar.ts";
import type { Extintor, Inspecao, Manutencao } from "./tipos.ts";

const carimbo = (d: Date) => ({ toDate: () => d }) as Extintor["criadoEm"];
const relido = (wb: WorkBook) => read(write(wb, { type: "array", bookType: "xlsx" }), { cellNF: true, cellStyles: true });
const linhas = (wb: WorkBook, aba: string) => utils.sheet_to_json<unknown[]>(wb.Sheets[aba], { header: 1, raw: false });

const extintor: Extintor = {
  codigo: "EXT-007", localId: "a", tipo: "pqs_abc", situacao: "ativo", carga: 4.5, patrimonio: "0012",
  localDescricao: "=1+1", proximaRecarga: "2027-03-31", ultimaRecarga: "2026-03-01", criadoEm: null,
};
const locais = [{ id: "a", nome: "Portaria São João", tipo: "ponto" as const }];
const inspecao: Inspecao & { codigo: string } = {
  codigo: "EXT-007", data: carimbo(new Date(2026, 2, 31, 23, 30)), uid: "u", inspecionadoPor: "Ana", resultado: "atencao",
  checklist: { lacre: "ok", pressao: "problema", partes: "ok", cilindro: "ok", instrucoes: "ok", sinalizacao: "nao_se_aplica" },
  observacao: "ponteiro fora", datasAlteradas: { proximaRecarga: "2027-03-31" }, datasAnteriores: { proximaRecarga: null },
};
const manutencao: Manutencao & { codigo: string } = {
  codigo: "EXT-007", data: carimbo(new Date(2026, 2, 1, 0, 5)), uid: "u", registradoPor: "Ana", tipo: "nivel3_teste_hidrostatico",
  dataServico: "2026-03-01", proximaData: "2031-03-31", proximaRecarga: "2027-03-31", empresa: null, numeroOS: "007",
  observacao: null, novoCodigo: null,
};

test("abas, datas sem deslocamento de fuso, acentos, códigos como texto e nenhuma fórmula", () => {
  const antes = process.env.TZ;
  try {
    for (const tz of ["America/Sao_Paulo", "Pacific/Auckland", "UTC"]) {
      process.env.TZ = tz;
      const wb = relido(montarPlanilha(
        [extintor], locais,
        [{ ...inspecao, data: carimbo(new Date(2026, 2, 31, 23, 30)) }],
        [{ ...manutencao, data: carimbo(new Date(2026, 2, 1, 0, 5)) }],
      ));
      assert.deepEqual(wb.SheetNames, ["Extintores", "Inspeções do mês", "Manutenções"]);

      const [titulos, x] = linhas(wb, "Extintores") as string[][];
      const de = (t: string) => x[titulos.indexOf(t)];
      assert.equal(de("Código"), "EXT-007", tz);
      assert.equal(de("Local"), "Portaria São João");
      assert.equal(de("Tipo"), "Pó químico ABC");
      assert.equal(de("Patrimônio"), "0012");
      assert.equal(de("Próxima recarga"), "31/03/2027", tz);
      assert.equal(de("Situação"), "Ativo");
      for (const c of Object.values(wb.Sheets.Extintores)) assert.equal((c as { f?: string }).f, undefined);
      assert.equal(de("Descrição do local"), "=1+1");

      const [ti, i] = linhas(wb, "Inspeções do mês") as string[][];
      assert.equal(i[ti.indexOf("Registrada em")], "31/03/2026 23:30", tz);
      assert.equal(i[ti.indexOf("Manômetro na faixa verde / peso (CO2)")], "Problema");
      assert.equal(i[ti.indexOf("Datas alteradas")], "Próxima recarga: sem data → 31/03/2027");

      const [tm, m] = linhas(wb, "Manutenções") as string[][];
      assert.equal(m[tm.indexOf("Data do serviço")], "01/03/2026", tz);
      assert.equal(m[tm.indexOf("Próximo teste hidrostático")], "31/03/2031");
      assert.equal(m[tm.indexOf("Registrada em")], "01/03/2026 00:05", tz);
      assert.equal(m[tm.indexOf("Número da OS")], "007");
      assert.ok(wb.Sheets.Extintores["!cols"]?.length);
    }
  } finally {
    if (antes === undefined) delete process.env.TZ;
    else process.env.TZ = antes;
  }
});

test("total igual ao filtro e abas vazias só com o cabeçalho", () => {
  const tres = [1, 2, 3].map((n) => ({ ...extintor, codigo: `EXT-00${n}` }));
  const wb = relido(montarPlanilha(tres, locais, [], []));
  assert.equal(linhas(wb, "Extintores").length, 4);
  assert.equal(linhas(wb, "Inspeções do mês").length, 1);
  assert.equal(linhas(wb, "Manutenções").length, 1);
  assert.equal(linhas(relido(montarPlanilha([], [], [], [])), "Extintores").length, 1);
});

test("objeto vindo do banco vira texto, nunca fórmula; texto enorme é cortado", () => {
  const ruim = { t: "n", v: 1, f: "1+1" } as unknown as string;
  const wb = relido(montarPlanilha(
    [{ ...extintor, localDescricao: ruim, proximaRecarga: ruim, patrimonio: "a".repeat(40_000), criadoEm: null, ultimaInspecao: ruim as never }],
    locais, [], [],
  ));
  const celulas = Object.values(wb.Sheets.Extintores) as { f?: string; v?: unknown }[];
  for (const c of celulas) assert.equal(c.f, undefined);
  const [titulos, x] = linhas(wb, "Extintores") as string[][];
  for (const t of ["Descrição do local", "Próxima recarga", "Última inspeção"]) assert.equal(x[titulos.indexOf(t)], JSON.stringify(ruim), t);
  assert.equal(x[titulos.indexOf("Patrimônio")].length, 32_767);
});
