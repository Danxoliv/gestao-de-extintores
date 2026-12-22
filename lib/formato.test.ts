import assert from "node:assert/strict";
import { test } from "node:test";
import {
  combina, doFormulario, erroNativo, formatarData, lerNumero, mensagemErro, mostrarValor, paraFormulario, SEM_INTERNET, nomeDoLocal } from "./formato.ts";
import { ErroDados, limpar } from "./validar.ts";

test("formatarData não passa por Date", () => {
  assert.equal(formatarData("2027-08-01"), "01/08/2027");
  assert.equal(formatarData(null), "sem data");
});

test("lerNumero aceita vírgula e recusa texto", () => {
  assert.equal(lerNumero(" 4,5 "), 4.5);
  assert.equal(lerNumero("4.5"), 4.5);
  assert.equal(lerNumero(""), null);
  for (const t of ["4kg", "1.000,5", "-1", "1e3", ","]) assert.ok(Number.isNaN(lerNumero(t)), t);
});

test("combina ignora acento e maiúscula, e aceita o código curto", () => {
  assert.ok(combina("veiculo", ["Veículo Azul"]));
  assert.ok(combina("GALPÃO", ["galpao 2"]));
  assert.ok(combina("ext41", ["EXT-041"]));
  assert.ok(combina(" ", []));
  assert.ok(!combina("xyz", ["EXT-041", null, undefined]));
});

test("mostrarValor", () => {
  const locais = new Map([["l1", "Portaria"]]);
  assert.equal(mostrarValor("localId", "l1", locais), "Portaria");
  assert.equal(mostrarValor("localId", "sumiu", locais), "Local excluído");
  assert.equal(mostrarValor("carga", 4.5, locais), "4,5");
  assert.equal(mostrarValor("proximaRecarga", "2027-08-31", locais), "31/08/2027");
  assert.equal(mostrarValor("patrimonio", null, locais), "Não informado");
});

test("abrir e salvar o formulário sem mexer não muda nada", () => {
  const ficha = { localId: "l1", tipo: "co2", situacao: "ativo", carga: 4.5, anoFabricacao: 2020, patrimonio: "007" } as const;
  const novo = doFormulario(paraFormulario(ficha));
  for (const [c, v] of Object.entries(novo))
    assert.equal(limpar(v), limpar(ficha[c as keyof typeof ficha]), c);
});

test("mensagemErro", () => {
  assert.equal(mensagemErro(new ErroDados("em_uso", "Há extintores.")), "Há extintores.");
  assert.equal(mensagemErro({ code: "unavailable" }), SEM_INTERNET);
  assert.match(mensagemErro({ code: "permission-denied" }), /Pode ser falta de permissão ou algum dado inválido/);
  assert.match(mensagemErro({ code: "resource-exhausted" }), /limite de uso/);
  assert.match(mensagemErro({ code: "unauthenticated" }), /entre de novo/);
  assert.match(mensagemErro({ code: "aborted" }), /ao mesmo tempo/);
  assert.match(mensagemErro(undefined), /internet/);
});

test("erroNativo", () => {
  const erro = (type: string, validity: Partial<ValidityState>) => erroNativo({ type, validity: { valid: false, ...validity } });
  assert.equal(erroNativo({ type: "text", validity: { valid: true } }), "");
  assert.equal(erro("date", { badInput: true, valueMissing: true }), "Data incompleta.");
  assert.equal(erro("date", { valueMissing: true }), "Informe a data.");
  assert.equal(erro("text", { valueMissing: true }), "Preencha este campo.");
  assert.equal(erro("select-one", { valueMissing: true }), "Escolha uma opção.");
  assert.equal(erro("date", { rangeOverflow: true }), "A data não pode ser futura.");
  // Uma regra sem texto próprio continua barrando.
  assert.ok(erro("text", { tooLong: true }));
});

test("nome do local leva unidade e setor quando houver", () => {
  assert.equal(nomeDoLocal({ nome: "Portaria" }), "Portaria");
  assert.equal(nomeDoLocal({ nome: "Portaria", unidade: "Base A", setor: "Pátio" }), "Portaria · Base A · Pátio");
  assert.equal(nomeDoLocal({ nome: "Portaria", unidade: null, setor: "Pátio" }), "Portaria · Pátio");
});
