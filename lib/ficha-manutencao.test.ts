import assert from "node:assert/strict";
import { test } from "node:test";
import { avisosManutencao, datasDaManutencao, faltasManutencao, type FichaManutencao } from "./ficha-manutencao.ts";

const recarga: FichaManutencao = {
  tipo: "nivel2_recarga", dataServico: "2026-03-10", proximaData: "2027-03-31", recarregado: false, proximaRecarga: "",
};
const teste: FichaManutencao = { ...recarga, tipo: "nivel3_teste_hidrostatico", proximaData: "2031-03-31" };

test("faltasManutencao: ordem da tela e próxima data só onde existe", () => {
  assert.deepEqual(faltasManutencao(recarga, "Ana", "2026-03-10"), {});
  assert.deepEqual(Object.keys(faltasManutencao({ ...recarga, tipo: "", dataServico: "" }, "", "2026-03-10")), ["tipo", "dataServico", "quem"]);
  assert.deepEqual(Object.keys(faltasManutencao(recarga, "Ana", "2026-03-09")), ["dataServico"]);
  assert.deepEqual(Object.keys(faltasManutencao({ ...recarga, proximaData: "2026-03-10" }, "Ana", "2026-03-10")), ["proximaData"]);
  assert.deepEqual(faltasManutencao({ ...recarga, tipo: "nivel1", proximaData: "" }, "Ana", "2026-03-10"), {});
  assert.deepEqual(Object.keys(faltasManutencao({ ...teste, recarregado: true }, "Ana", "2026-03-10")), ["proximaRecarga"]);
});

test("datasDaManutencao: só o que o tipo grava", () => {
  assert.deepEqual(datasDaManutencao(recarga), { ultimaRecarga: "2026-03-10", proximaRecarga: "2027-03-31" });
  assert.deepEqual(datasDaManutencao({ ...teste, proximaRecarga: "2027-03-31" }), {
    ultimoTesteHidrostatico: "2026-03-10", proximoTesteHidrostatico: "2031-03-31",
  });
  assert.equal(datasDaManutencao({ ...teste, recarregado: true, proximaRecarga: "2027-03-31" }).proximaRecarga, "2027-03-31");
  assert.deepEqual(datasDaManutencao({ ...recarga, tipo: "nivel1" }), {});
});

test("avisosManutencao: data anterior à da ficha e muito distante", () => {
  const visto = { ultimaRecarga: "2025-03-10", proximaRecarga: "2026-03-31" };
  assert.deepEqual(avisosManutencao(visto, datasDaManutencao(recarga), "2026-03-10"), []);
  assert.equal(avisosManutencao({ proximaRecarga: "2028-03-31" }, datasDaManutencao(recarga), "2026-03-10").length, 1);
  assert.equal(avisosManutencao(visto, datasDaManutencao({ ...recarga, proximaData: "2072-03-31" }), "2026-03-10").length, 1);
});
