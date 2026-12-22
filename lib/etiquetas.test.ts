import assert from "node:assert/strict";
import { test } from "node:test";
import QRCode from "qrcode";
import { caminhoQr, emFolhas, POR_FOLHA } from "./etiquetas.ts";

test("folhas de 18, sem folha vazia no fim", () => {
  const folhas = (n: number) => emFolhas(Array.from({ length: n }, (_, i) => i)).map((f) => f.length);
  assert.deepEqual(folhas(0), []);
  assert.deepEqual(folhas(1), [1]);
  assert.deepEqual(folhas(POR_FOLHA), [18]);
  assert.deepEqual(folhas(19), [18, 1]);
  assert.deepEqual(folhas(106), [18, 18, 18, 18, 18, 16]);
});

test("o caminho reproduz a matriz do QR, com margem de 4 módulos", () => {
  for (const codigo of ["EXT-001", "EXT-041", "EXT-1000"]) {
    const { lado, d } = caminhoQr(codigo);
    assert.equal(lado, 29); // versão 1 (21) + 4 de cada lado
    const escuros = new Set([...d.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map((m) => `${Number(m[1]) - 4},${Number(m[2]) - 4}`));
    const { modules, segments } = QRCode.create(codigo, { errorCorrectionLevel: "H" });
    assert.equal(Buffer.from(segments[0].data as Uint8Array).toString(), codigo); // só o código, sem endereço
    for (let l = 0; l < 21; l++)
      for (let c = 0; c < 21; c++) assert.equal(escuros.has(`${c},${l}`), !!modules.get(l, c), `${codigo} ${l},${c}`);
  }
});
