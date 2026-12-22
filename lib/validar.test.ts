import assert from "node:assert/strict";
import { test } from "node:test";
import { dataValida, ErroDados, limpar, validarCampo } from "./validar.ts";

test("dataValida aceita só datas reais em YYYY-MM-DD", () => {
  for (const d of ["2027-08-31", "2028-02-29", "2000-02-29"]) assert.ok(dataValida(d), d);
  for (const d of ["2027-02-31", "2027-02-29", "2100-02-29", "2027-04-31", "2027-13-01", "2027-00-10", "2027-01-00", "0000-01-01", "2027-8-31", "31/08/2027", "2027-08-31T00:00", "2027-08-31\n", ""])
    assert.ok(!dataValida(d), d);
});

test("limpar iguala undefined, null e vazio", () => {
  for (const v of [undefined, null, "", "  "]) assert.equal(limpar(v), null);
  assert.equal(limpar(" a "), "a");
  assert.equal(limpar(0), 0);
});

test("validarCampo", () => {
  const ok = [["localId", "l1"], ["tipo", "co2"], ["situacao", "ativo"], ["proximaRecarga", null], ["carga", 4.5], ["anoFabricacao", 2020], ["fabricante", "X"]] as const;
  for (const [c, v] of ok) validarCampo(c, v);
  const ruins = [
    ["codigo", "EXT-002"], ["ultimoHistoricoId", "h"], ["toString", "x"], ["localId", null], ["tipo", null], ["tipo", "toString"],
    ["situacao", "x"], ["proximaRecarga", "2027-02-31"], ["carga", NaN], ["carga", "4"], ["anoFabricacao", 2020.5], ["fabricante", 1],
  ] as const;
  for (const [c, v] of ruins)
    assert.throws(() => validarCampo(c, v), (e) => e instanceof ErroDados && e.motivo === "invalido", `${c}=${v}`);
});
