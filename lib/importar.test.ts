import assert from "node:assert/strict";
import { test } from "node:test";
import { comGrupos, fimDoMes, gruposDeTipo, planejarImportacao, type Ajustes, type LocalExistente } from "./importar.ts";
import type { LinhaBruta } from "./planilha.ts";

const HOJE = "2026-12-21";
let proxima = 3;
const linha = (l: Partial<LinhaBruta>): LinhaBruta => ({
  linha: proxima++, numero: proxima, unidade: "Base A", setor: "Pátio", tipo: "ABC", capacidade: "08KG", patrimonio: null,
  serie: "S/I", selo: "S/I", recarga: "2027-08-01", testeHidrostatico: null, condicao: "Apto", responsavel: "Ana",
  referencia: "Portaria", ...l,
});
const planejar = (linhas: LinhaBruta[], ajustes?: Ajustes, codigos: string[] = [], locais: LocalExistente[] = []) =>
  planejarImportacao(linhas, { locais, codigos }, HOJE, ajustes);
const avisos = (linhas: LinhaBruta[], ajustes?: Ajustes) => planejar(linhas, ajustes).avisos.map((a) => [a.linha, a.tipo]);

test("ponto fixo: todos os campos", () => {
  const p = planejar([linha({
    linha: 3, numero: 41, patrimonio: 123, serie: "\tAB 1 ", selo: " Z9\t", capacidade: "4,5 kg", condicao: "inapto",
  })]);
  assert.deepEqual(p.avisos, []);
  assert.deepEqual(p.ignorados, []);
  assert.deepEqual(p.nomesEquipe, ["Ana"]);
  const [local] = p.locais;
  assert.deepEqual(local, { linha: 3, id: local.id, nome: "Portaria", tipo: "ponto", unidade: "Base A", setor: "Pátio", observacao: null });
  assert.deepEqual(p.extintores, [{
    linha: 3, codigo: "EXT-041", localId: local.id, tipo: "pqs_abc", carga: 4.5, unidade: "kg", patrimonio: "123",
    numeroCilindro: "AB 1", seloInmetro: "Z9", proximaRecarga: "2027-08-31", proximoTesteHidrostatico: null,
    situacao: "ativo", situacaoInspecao: "atencao",
  }]);
});

test("veículo: nome é o patrimônio, mesmo local mesmo com unidade diferente, com aviso", () => {
  for (const referencia of ["CARRETA", "Cavalo mecânico", "escavadeira 2"]) {
    const p = planejar([
      linha({ linha: 3, patrimonio: "VEI001", referencia }),
      linha({ linha: 4, patrimonio: " vei001 ", referencia, unidade: "Base B" }),
    ]);
    assert.deepEqual(p.locais.map((l) => [l.nome, l.tipo, l.unidade, l.observacao]), [["VEI001", "veiculo", "Base A", referencia]]);
    assert.deepEqual(p.extintores.map((e) => [e.localId, e.patrimonio]), Array(2).fill([p.locais[0].id, null]));
    assert.deepEqual(p.avisos.map((a) => [a.linha, a.tipo]), [
      [3, "patrimonio_repetido"], [4, "patrimonio_repetido"], [4, "veiculo_divergente"],
    ]);
  }
});

test("ponto: o mesmo só com nome, unidade e setor iguais; ids não se confundem", () => {
  const p = planejar([
    linha({}), linha({ referencia: " PORTARIA " }), linha({ setor: "Oficina" }), linha({ unidade: "Base B" }),
    linha({ referencia: "a|b", setor: "c" }), linha({ referencia: "a", setor: "b|c" }), linha({ referencia: "a/b" }),
  ]);
  assert.equal(p.locais.length, 6);
  assert.equal(new Set(p.locais.map((l) => l.id)).size, 6);
  assert.equal(p.extintores[0].localId, p.extintores[1].localId);
  assert.ok(p.locais.every((l) => !l.id.includes("/")));
});

test("reaproveita locais existentes, inclusive o importado que foi renomeado", () => {
  const manual: LocalExistente = { id: "manual", nome: "PORTARIA", tipo: "ponto", unidade: "base a", setor: "Patio" };
  const p = planejar([linha({})], {}, [], [manual]);
  assert.deepEqual([p.locais.length, p.extintores[0].localId], [0, "manual"]);
  const { id } = planejar([linha({})]).locais[0];
  assert.deepEqual(planejar([linha({})], {}, [], [{ ...manual, id, nome: "Recepção" }]).locais, []);
});

test("fim do mês", () => {
  const casos: Record<string, string | null> = {
    "2027-08-01": "2027-08-31", "01/02/2028": "2028-02-29", "02/2027": "2027-02-28", "2/2100": "2100-02-28",
    "ago/27": "2027-08-31", "Fev-28": "2028-02-29", "dez/2027": "2027-12-31",
    "13/2027": null, "31/02/2027": null, "Aug-27": null, "2027": null, "46600": null, "sem data": null,
  };
  for (const [t, esperado] of Object.entries(casos)) assert.equal(fimDoMes(t), esperado, t);
});

test("Nº inválido ou repetido bloqueia só a própria linha; excluir uma repetida libera a outra", () => {
  const linhas = [
    linha({ linha: 3, numero: null }), linha({ linha: 4, numero: "x" }), linha({ linha: 5, numero: 1.5 }),
    linha({ linha: 6, numero: 7 }), linha({ linha: 7, numero: "007" }), linha({ linha: 8, numero: "8" }),
  ];
  const p = planejar(linhas);
  assert.deepEqual(p.ignorados.map((i) => [i.linha, i.motivo]), [
    [3, "codigo_invalido"], [4, "codigo_invalido"], [5, "codigo_invalido"], [6, "codigo_repetido"], [7, "codigo_repetido"],
  ]);
  assert.deepEqual(p.extintores.map((e) => e.codigo), ["EXT-008"]);
  assert.deepEqual(planejar(linhas, { 7: { excluir: true } }).extintores.map((e) => e.codigo), ["EXT-007", "EXT-008"]);
});

test("código existente é ignorado, sem aviso e sem criar local", () => {
  const p = planejar([linha({ numero: 5, recarga: null })], {}, ["EXT-005"]);
  assert.deepEqual([p.locais, p.extintores, p.avisos], [[], [], []]);
  assert.equal(p.ignorados[0].motivo, "ja_existe");
});

test("tipos, NA e tipo desconhecido, com ajustes que não alteram a entrada", () => {
  const linhas = [
    linha({ linha: 3, tipo: " bc " }), linha({ linha: 4, tipo: "EM" }),
    linha({ linha: 5, tipo: "NA", capacidade: "NA", recarga: null, condicao: null, patrimonio: "VEI9", referencia: "Cavalo" }),
    linha({ linha: 6, tipo: "XYZ", setor: "Outro" }), linha({ linha: 7, tipo: null }),
  ];
  const antes = structuredClone(linhas);
  const p = planejar(linhas);
  assert.deepEqual(p.extintores.map((e) => e.tipo), ["pqs_bc", "espuma"]);
  assert.deepEqual(p.locais.map((l) => l.nome), ["Portaria", "VEI9"]);
  assert.deepEqual(p.avisos.map((a) => [a.linha, a.tipo, a.valor]), [
    [5, "sem_extintor", undefined], [6, "tipo_desconhecido", "XYZ"], [7, "tipo_desconhecido", undefined],
  ]);
  assert.deepEqual(p.ignorados.map((i) => [i.linha, i.motivo]), [[6, "tipo_pendente"], [7, "tipo_pendente"]]);

  const ajustes: Ajustes = Object.freeze({
    3: { tipo: "co2" }, 4: { tipo: "sem_extintor" }, 5: { tipo: "agua" }, 6: { tipo: "outro" }, 7: { excluir: true },
  });
  const q = planejar(linhas, ajustes);
  assert.deepEqual(q.extintores.map((e) => [e.linha, e.tipo]), [[3, "co2"], [5, "agua"], [6, "outro"]]);
  assert.deepEqual(q.ignorados.map((i) => i.motivo), ["excluida"]);
  assert.deepEqual(linhas, antes);
});

test("sem nome de local bloqueia a linha", () => {
  const p = planejar([linha({ referencia: "S/I" }), linha({ referencia: "Carreta", patrimonio: "s/i" })]);
  assert.deepEqual(p.ignorados.map((i) => i.motivo), ["sem_local", "sem_local"]);
});

test("avisos de repetição, datas, condição e capacidade", () => {
  assert.deepEqual(avisos([
    linha({ linha: 3, patrimonio: 10, serie: "s1" }), linha({ linha: 4, patrimonio: "10", serie: "S1" }),
    linha({ linha: 5, recarga: null }), linha({ linha: 6, recarga: "11/2026" }),
    linha({ linha: 7, recarga: "2026-12-01" }), linha({ linha: 8, recarga: "11/2026", condicao: "Inapto" }),
    linha({ linha: 9, condicao: "Talvez" }), linha({ linha: 10, capacidade: "8" }), linha({ linha: 11, recarga: "breve" }),
    linha({ linha: 12, capacidade: "10L" }), linha({ linha: 13, testeHidrostatico: "2020-01-01" }),
  ]), [
    [3, "patrimonio_repetido"], [3, "serie_repetida"], [4, "patrimonio_repetido"], [4, "serie_repetida"],
    [5, "sem_recarga"], [6, "apto_vencido"], [9, "valor_desconhecido"], [10, "valor_desconhecido"],
    [11, "valor_desconhecido"], [11, "sem_recarga"], [13, "apto_vencido"],
  ]);
});

test("setor em unidade incomum: só a minoria; empate não avisa; excluída não conta", () => {
  const linhas = [linha({ linha: 3 }), linha({ linha: 4 }), linha({ linha: 5, unidade: "Base B" })];
  assert.deepEqual(avisos(linhas), [[5, "setor_incomum"]]);
  assert.deepEqual(avisos(linhas, { 3: { excluir: true } }), []);
});

test("tipo escolhido por valor vale para as linhas iguais; o ajuste da linha prevalece", () => {
  const linhas = [
    linha({ linha: 3, numero: 1, tipo: "PQS ABC" }), linha({ linha: 4, numero: 2, tipo: " pqs  abc" }),
    linha({ linha: 5, numero: 3, tipo: "PQS ABC" }), linha({ linha: 6, numero: 4, tipo: null }),
    linha({ linha: 7, numero: 5, tipo: "PQS ABC" }), linha({ linha: 8, numero: 6, tipo: "PQS ABC" }),
    linha({ linha: 9, numero: "x", tipo: "PQS ABC" }), linha({ linha: 10, numero: 8, tipo: "ABC" }),
  ];
  const ajustes: Ajustes = { 5: { tipo: "co2" }, 7: { excluir: true } };
  const grupos = gruposDeTipo(linhas, ["EXT-006"], ajustes);
  assert.deepEqual(grupos, [
    { chave: "pqs abc", valor: "PQS ABC", linhas: [3, 4] },
    { chave: "", valor: null, linhas: [6] },
  ]);
  const p = planejar(linhas, comGrupos(ajustes, grupos, { "pqs abc": "pqs_abc" }), ["EXT-006"]);
  assert.deepEqual(p.extintores.map((e) => [e.linha, e.tipo]), [[3, "pqs_abc"], [4, "pqs_abc"], [5, "co2"], [10, "pqs_abc"]]);
  assert.deepEqual(p.ignorados.map((i) => [i.linha, i.motivo]), [
    [6, "tipo_pendente"], [7, "excluida"], [8, "ja_existe"], [9, "codigo_invalido"],
  ]);
  // "Sem extintor" para o grupo não pode criar o local de um extintor que já existe.
  const sem = planejar(linhas, comGrupos(ajustes, grupos, { "pqs abc": "sem_extintor" }), ["EXT-006"]);
  assert.ok(sem.ignorados.some((i) => i.linha === 8 && i.motivo === "ja_existe"));
});
