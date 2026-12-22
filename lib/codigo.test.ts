import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizarCodigo, proximoCodigo } from "./codigo.ts";

test("normaliza as formas aceitas", () => {
  for (const t of ["41", "041", "0041", "ext-041", " EXT-041 ", "EXT041", "ext 41"]) assert.equal(normalizarCodigo(t), "EXT-041", t);
  assert.equal(normalizarCodigo("1"), "EXT-001");
  assert.equal(normalizarCodigo("1000"), "EXT-1000");
});

test("recusa inválidos e zero", () => {
  for (const t of ["", " ", "0", "000", "EXT-000", "EXT-", "abc", "-41", "4.1", "41a", "4 1", "EXT--41", "1234567", "EXT-041/x"])
    assert.equal(normalizarCodigo(t), null, t);
});

test("próximo código é o maior + 1", () => {
  assert.equal(proximoCodigo([]), "EXT-001");
  assert.equal(proximoCodigo(["EXT-010", "EXT-002", "lixo"]), "EXT-011");
  assert.equal(proximoCodigo(["EXT-999", "EXT-1000"]), "EXT-1001");
  assert.equal(proximoCodigo(["EXT-999998"]), "EXT-999999");
  assert.throws(() => proximoCodigo(["EXT-999999"]), { name: "ErroDados" });
});
