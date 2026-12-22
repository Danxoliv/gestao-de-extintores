import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setLogLevel, updateDoc, type Firestore } from "firebase/firestore";
import { cadastrarExtintor } from "../lib/extintores.ts";
import { gravarImportacao } from "../lib/gravar-importacao.ts";
import { planejarImportacao, type LocalExistente } from "../lib/importar.ts";
import { criarLocal } from "../lib/locais.ts";
import type { LinhaBruta } from "../lib/planilha.ts";

let env: RulesTestEnvironment;
let tec: Firestore;
const como = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;

// 25 linhas em 25 locais: mais de um lote de locais (20) e de extintores (10).
const LINHAS: LinhaBruta[] = Array.from({ length: 25 }, (_, i) => ({
  linha: i + 3, numero: i + 1, unidade: "Base A", setor: "Pátio", tipo: "ABC", capacidade: "08KG", patrimonio: i + 100,
  serie: null, selo: null, recarga: "2027-08-01", testeHidrostatico: null, condicao: "Apto", responsavel: "Ana",
  referencia: `Ponto ${i + 1}`,
}));
const vazio = planejarImportacao(LINHAS, { locais: [], codigos: [] }, "2026-12-21");

async function planejarDeNovo() {
  const [l, e] = await Promise.all([getDocs(collection(tec, "locais")), getDocs(collection(tec, "extintores"))]);
  const locais = l.docs.map((d) => ({ ...d.data(), id: d.id }) as LocalExistente);
  return planejarImportacao(LINHAS, { locais, codigos: e.docs.map((d) => d.id) }, "2026-12-21");
}
const tamanhos = async () =>
  Promise.all(["locais", "extintores"].map(async (c) => (await getDocs(collection(tec, c))).size));

before(async () => {
  setLogLevel("silent");
  env = await initializeTestEnvironment({
    projectId: "demo-extintores",
    firestore: { rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8") },
  });
});
after(() => env?.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc("users/tecnico").set({ role: "tecnico" }));
  tec = como("tecnico");
});

test("técnico importa tudo, e repetir não cria nem muda nada", async () => {
  const progresso: number[] = [];
  const r = await gravarImportacao(tec, vazio, "tecnico", (feitos, total) => {
    assert.equal(total, 50);
    progresso.push(feitos);
  });
  assert.deepEqual(r, {
    locais: { criados: 25, pulados: 0, falhas: [] }, extintores: { criados: 25, pulados: 0, falhas: [] },
  });
  assert.deepEqual(progresso, [20, 25, 35, 45, 50]);
  const ref = doc(tec, "extintores/EXT-001");
  const d = (await getDoc(ref)).data()!;
  assert.deepEqual(
    [d.proximaRecarga, d.situacaoInspecao, d.ultimoHistoricoId, d.fabricante, d.atualizadoPor, "linha" in d],
    ["2027-08-31", "ok", null, null, "tecnico", false],
  );
  const local = await getDoc(doc(tec, "locais", d.localId));
  assert.deepEqual(local.data(), { nome: "Ponto 1", tipo: "ponto", unidade: "Base A", setor: "Pátio", observacao: null });

  // Alguém edita um local; a prévia antiga é enviada de novo.
  await updateDoc(local.ref, { nome: "Renomeado" });
  assert.deepEqual(await gravarImportacao(tec, vazio, "tecnico"), {
    locais: { criados: 0, pulados: 25, falhas: [] }, extintores: { criados: 0, pulados: 25, falhas: [] },
  });
  assert.equal((await getDoc(local.ref)).data()!.nome, "Renomeado");
  assert.deepEqual((await getDoc(ref)).data(), d);
  assert.deepEqual(await tamanhos(), [25, 25]);

  const p = await planejarDeNovo();
  assert.deepEqual([p.locais.length, p.extintores.length], [0, 0]);
});

test("falha parcial: o resto é gravado, e repetir completa sem duplicar", async () => {
  // O local da linha 3 não vai no plano: só o extintor dela falha, os outros nove do lote entram.
  const r = await gravarImportacao(tec, { ...vazio, locais: vazio.locais.slice(1) }, "tecnico");
  assert.equal(r.extintores.criados, 24);
  assert.deepEqual(r.extintores.falhas.map((f) => [f.linha, f.nome]), [[3, "EXT-001"]]);
  assert.match(r.extintores.falhas[0].motivo, /local/);

  const p = await planejarDeNovo();
  assert.deepEqual([p.locais.length, p.extintores.length], [1, 1]);
  const r2 = await gravarImportacao(tec, p, "tecnico");
  assert.deepEqual([r2.locais.criados, r2.extintores.criados, r2.extintores.falhas], [1, 1, []]);
  assert.deepEqual(await tamanhos(), [25, 25]);
});

test("extintor criado por outra pessoa depois da prévia não muda nem derruba o lote", async () => {
  const localId = await criarLocal(tec, { nome: "Outro", tipo: "ponto" });
  await cadastrarExtintor(tec, { codigo: "5", localId, tipo: "co2", situacao: "ativo" }, "tecnico");
  const antes = (await getDoc(doc(tec, "extintores/EXT-005"))).data();
  const r = await gravarImportacao(tec, vazio, "tecnico");
  assert.deepEqual(r.extintores, { criados: 24, pulados: 1, falhas: [] });
  assert.deepEqual((await getDoc(doc(tec, "extintores/EXT-005"))).data(), antes);
});

test("duas importações ao mesmo tempo não duplicam", async () => {
  const [a, b] = await Promise.all([tec, como("tecnico")].map((db) => gravarImportacao(db, vazio, "tecnico")));
  assert.deepEqual([a.extintores.falhas, b.extintores.falhas, a.locais.falhas, b.locais.falhas], [[], [], [], []]);
  assert.equal(a.extintores.criados + b.extintores.criados, 25);
  assert.equal(a.locais.criados + b.locais.criados, 25);
  assert.deepEqual(await tamanhos(), [25, 25]);
});

test("login sem role não grava nada", async () => {
  const r = await gravarImportacao(como("semrole"), vazio, "semrole");
  assert.deepEqual([r.locais.criados, r.extintores.criados], [0, 0]);
  assert.deepEqual([r.locais.falhas.length, r.extintores.falhas.length], [25, 25]);
  assert.match(r.extintores.falhas[0].motivo, /permissão/);
  assert.deepEqual(await tamanhos(), [0, 0]);
});
