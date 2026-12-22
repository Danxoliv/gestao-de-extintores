import assert from "node:assert/strict";
import { test } from "node:test";
import { caminhoInterno } from "./caminho.ts";

test("mantém caminhos internos", () => {
  for (const c of ["/", "/e/EXT-041", "/lista?tipo=co2#topo"]) {
    assert.equal(caminhoInterno(c), c);
  }
});

test("rejeita o resto", () => {
  const ruins = [
    "https://exemplo.com",
    "javascript:alert(1)",
    "exemplo.com",
    "//exemplo.com",
    "/\\exemplo.com",
    "/.//evil.example",
    "/x/..//evil.example",
    "/%2e//evil.example",
    "/a\\b",
    "/\t/exemplo.com",
    "/\n/exemplo.com",
    "/a\u007f",
    "",
    null,
    undefined,
    42,
    ["/a"],
  ];
  for (const r of ruins) assert.equal(caminhoInterno(r), "/", JSON.stringify(r));
});
