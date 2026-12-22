import assert from "node:assert/strict";
import { test } from "node:test";
import { agruparAvisos, dataLocal, faltantes, nomesNovos, pendencias, somarTentativa } from "./previa.ts";

test("dataLocal usa o dia do aparelho", () => {
  assert.equal(dataLocal(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
});

test("agruparAvisos conta valores distintos e linhas", () => {
  const aviso = (linha: number, valor: string) =>
    ({ linha, codigo: null, tipo: "patrimonio_repetido" as const, mensagem: "m", valor });
  const [g] = agruparAvisos([aviso(1, "AB1"), aviso(2, "ab1"), aviso(3, "CD2")]);
  assert.equal(g.valores, 2);
  assert.equal(g.avisos.length, 3);
});

test("nomesNovos ignora acentos e maiúsculas", () => {
  assert.deepEqual(nomesNovos(["José"], ["jose", "Ana"]), ["Ana"]);
});

test("nova tentativa leva só o que falhou e soma o resultado", () => {
  const falha = { linha: 3, nome: "x", motivo: "m" };
  const plano = { locais: [{ linha: 2 }, { linha: 3 }], extintores: [{ linha: 3 }, { linha: 4 }] };
  const antes = {
    locais: { criados: 1, pulados: 0, falhas: [falha] },
    extintores: { criados: 1, pulados: 0, falhas: [falha] },
  };
  const resto = faltantes(plano as unknown as Parameters<typeof faltantes>[0], antes);
  assert.deepEqual(resto, { locais: [{ linha: 3 }], extintores: [{ linha: 3 }] });

  const depois = { criados: 1, pulados: 0, falhas: [] };
  const total = somarTentativa(antes, { locais: depois, extintores: depois });
  assert.deepEqual(total.extintores, { criados: 2, pulados: 0, falhas: [] });
});

test("pendencias diz o que falta, sem contar o que já existe ou foi excluído", () => {
  const ig = (motivo: Parameters<typeof pendencias>[0][number]["motivo"]) => ({ linha: 1, codigo: null, motivo, mensagem: "m" });
  assert.deepEqual(pendencias([ig("ja_existe"), ig("excluida")]), []);
  assert.deepEqual(pendencias([ig("tipo_pendente"), ig("tipo_pendente"), ig("sem_local"), ig("ja_existe")]), [
    "2 linhas precisam de tipo.", "1 linha precisa de correção na planilha.",
  ]);
});
