import assert from "node:assert/strict";
import { test } from "node:test";
import { avisoInspecao, avisosDatas, faltas, recarregarDatas } from "./ficha-inspecao.ts";

const tudoOk = { lacre: "ok", pressao: "ok", partes: "ok", cilindro: "ok", instrucoes: "ok", sinalizacao: "nao_se_aplica" } as const;

test("faltas: itens, observação só com problema, e nome", () => {
  assert.deepEqual(faltas(tudoOk, "", "Ana"), []);
  assert.deepEqual(faltas({ ...tudoOk, lacre: undefined }, "", ""), ["lacre", "quem"]);
  assert.deepEqual(faltas({ ...tudoOk, partes: "problema" }, "  ", "Ana"), ["observacao"]);
  assert.deepEqual(faltas({ ...tudoOk, partes: "problema" }, "pino solto", "Ana"), []);
});

test("avisoInspecao: quantos e quais itens", () => {
  assert.equal(avisoInspecao(tudoOk, "co2"), "Inspeção registrada: OK.");
  assert.equal(avisoInspecao({ ...tudoOk, lacre: "problema" }, "agua"), "Inspeção registrada com 1 problema: Lacre inteiro.");
  assert.equal(
    avisoInspecao({ ...tudoOk, partes: "problema", pressao: "problema" }, "co2"),
    "Inspeção registrada com 2 problemas: Peso dentro da tolerância; Mangueira, pino e bico sem dano.",
  );
});

test("avisosDatas: ordem das datas e mais de 10 anos, só no que mudou", () => {
  const datas = { ultimaRecarga: "2026-03-10", proximaRecarga: "2025-03-31", proximoTesteHidrostatico: "2036-03-11" };
  assert.equal(avisosDatas(datas, [], "2026-03-10").length, 0);
  assert.equal(avisosDatas(datas, ["proximaRecarga"], "2026-03-10").length, 1);
  assert.equal(avisosDatas(datas, ["proximoTesteHidrostatico"], "2026-03-10").length, 1);
  assert.equal(avisosDatas({ proximoTesteHidrostatico: "2036-03-10" }, ["proximoTesteHidrostatico"], "2026-03-10").length, 0);
});

test("recarregarDatas mantém só o que a pessoa digitou e não está em conflito", () => {
  const antes = { ultimaRecarga: "2025-01-31", proximaRecarga: "2026-01-31" };
  const agora = { ultimaRecarga: "2025-02-28", proximaRecarga: "2026-02-28" };
  const digitadas = {
    ultimaRecarga: "2025-01-31", proximaRecarga: "2027-01-31",
    ultimoTesteHidrostatico: "2024-01-31", proximoTesteHidrostatico: "",
  };
  assert.deepEqual(recarregarDatas(digitadas, antes, agora, {}), {
    ultimaRecarga: "2025-02-28", proximaRecarga: "2027-01-31",
    ultimoTesteHidrostatico: "2024-01-31", proximoTesteHidrostatico: "",
  });
  assert.equal(recarregarDatas(digitadas, antes, agora, { proximaRecarga: "2026-02-28" }).proximaRecarga, "2026-02-28");
});
