import assert from "node:assert/strict";
import { test } from "node:test";
import { lerDiasAviso } from "./config.ts";

test("dias de aviso: inteiro zero ou maior, senão 30", () => {
  for (const [v, esperado] of [[0, 0], [45, 45], ["45", 45], [" 7 ", 7]] as const) assert.equal(lerDiasAviso(v), esperado);
  for (const v of ["", " ", "abc", "4.5", "-1", -1, 4.5, NaN, Infinity, null, undefined, [], {}, true])
    assert.equal(lerDiasAviso(v), 30, String(v));
});
