import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setLogLevel, Timestamp, type Firestore } from "firebase/firestore";
import { cadastrarExtintor } from "../lib/extintores.ts";
import { alterarExtintor } from "../lib/historico.ts";
import { inspecoesDoMes, registrarInspecao } from "../lib/inspecao.ts";
import {
  manutencoesDe, registrarManutencao, substituirExtintor, type PedidoManutencao, type PedidoSubstituicao,
} from "../lib/manutencao.ts";
import { dataLocal } from "../lib/previa.ts";
import { somarDias } from "../lib/status.ts";
import type { CamposExtintor, Checklist, Extintor, Historico, Manutencao } from "../lib/tipos.ts";
import { ErroDados, type MotivoErro } from "../lib/validar.ts";

const BASE: CamposExtintor = {
  localId: "l1", localDescricao: "Entrada", tipo: "pqs_abc", situacao: "ativo", carga: 4, patrimonio: "77",
  ultimaRecarga: "2025-08-31", proximaRecarga: "2026-08-31",
};
const CHECK: Checklist = { lacre: "problema", pressao: "ok", partes: "ok", cilindro: "ok", instrucoes: "ok", sinalizacao: "ok" };
let env: RulesTestEnvironment;
let tec: Firestore;
let adm: Firestore;

const como = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const ler = async (codigo = "EXT-001") => (await getDoc(doc(tec, "extintores", codigo))).data() as Extintor;
const sub = async (nome: string, codigo = "EXT-001") => (await getDocs(collection(tec, "extintores", codigo, nome))).docs;
const manut = async (id: string, codigo = "EXT-001") => (await getDoc(doc(tec, "extintores", codigo, "manutencoes", id))).data() as Manutencao;
const hist = async (id: string, codigo = "EXT-001") => (await getDoc(doc(tec, "extintores", codigo, "historico", id))).data() as Historico;
const codigos = async () => (await getDocs(collection(tec, "extintores"))).docs.map((d) => d.id);
const mudar = (visto: Partial<CamposExtintor>, novo: Partial<CamposExtintor>) =>
  alterarExtintor(tec, { codigo: "EXT-001", alteradoPor: "Pessoa Teste", uid: "tecnico", visto, novo });

const recarregar = (id: string, extra: Partial<PedidoManutencao> = {}, db = tec, uid = "tecnico") =>
  registrarManutencao(db, {
    id, codigo: "EXT-001", tipo: "nivel2_recarga", dataServico: "2026-09-10", proximaData: "2027-09-30",
    registradoPor: " Pessoa Teste ", uid, visto: BASE, ...extra,
  });
const substituir = (id: string, extra: Partial<PedidoSubstituicao> = {}, db = tec, uid = "tecnico") =>
  substituirExtintor(db, {
    id, codigo: "EXT-001", dataServico: "2026-09-10", registradoPor: "Pessoa Teste", uid, visto: BASE,
    novo: { tipo: "co2", carga: 6, proximaRecarga: "2027-09-30" }, destino: "fora_de_uso", codigos: ["EXT-001", "EXT-002"], ...extra,
  });

async function falha(p: Promise<unknown>, motivo: MotivoErro): Promise<ErroDados> {
  let erro: unknown;
  await p.catch((e) => { erro = e; });
  assert.ok(erro instanceof ErroDados, `esperava ErroDados ${motivo}, veio ${erro}`);
  assert.equal(erro.motivo, motivo);
  return erro;
}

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
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc("users/admin").set({ role: "admin" });
    await db.doc("users/tecnico").set({ role: "tecnico" });
    await db.doc("locais/l1").set({ nome: "Local 1", tipo: "ponto" });
    await db.doc("locais/l2").set({ nome: "Local 2", tipo: "veiculo" });
  });
  tec = como("tecnico");
  adm = como("admin");
  await cadastrarExtintor(tec, { ...BASE, codigo: "1" }, "tecnico");
  await cadastrarExtintor(tec, { ...BASE, codigo: "2" }, "tecnico");
});

test("recarga: datas, histórico e manutenção juntos, sem mexer no resto", async () => {
  await registrarInspecao(tec, {
    id: "i1", codigo: "EXT-001", checklist: CHECK, observacao: "Lacre", inspecionadoPor: "Pessoa Teste", uid: "tecnico",
    visto: BASE, novo: { proximaRecarga: "2026-10-31" },
  });
  const antes = await ler();
  await recarregar("m1", { visto: antes, empresa: " Empresa X ", numeroOS: "12", observacao: "" });
  const { ultimaRecarga, proximaRecarga, ultimoHistoricoId, atualizadoEm, ...resto } = await ler();
  assert.deepEqual([ultimaRecarga, proximaRecarga, ultimoHistoricoId], ["2026-09-10", "2027-09-30", "m1"]);
  assert.ok(atualizadoEm);
  assert.deepEqual([resto.situacaoInspecao, resto.datasParaRevisar], ["atencao", true]);
  for (const [c, v] of Object.entries(resto)) assert.deepEqual(v, antes[c as keyof Extintor], c);

  const { data, ...m } = await manut("m1");
  assert.ok(data instanceof Timestamp);
  assert.deepEqual(m, {
    uid: "tecnico", registradoPor: "Pessoa Teste", tipo: "nivel2_recarga", dataServico: "2026-09-10", proximaData: "2027-09-30",
    proximaRecarga: null, empresa: "Empresa X", numeroOS: "12", observacao: null, novoCodigo: null,
  });
  const h = await hist("m1");
  assert.deepEqual([h.origem, h.alteradoPor], ["manutencao", "Pessoa Teste"]);
  assert.deepEqual(h.alteracoes, [
    { campo: "ultimaRecarga", valorAntigo: "2025-08-31", valorNovo: "2026-09-10" },
    { campo: "proximaRecarga", valorAntigo: "2026-10-31", valorNovo: "2027-09-30" },
  ]);
});

test("teste hidrostático, com e sem a recarga junto", async () => {
  const teste = { tipo: "nivel3_teste_hidrostatico", proximaData: "2031-09-30" } as const;
  await recarregar("m1", teste);
  let d = await ler();
  assert.deepEqual([d.ultimoTesteHidrostatico, d.proximoTesteHidrostatico, d.ultimaRecarga, d.proximaRecarga],
    ["2026-09-10", "2031-09-30", "2025-08-31", "2026-08-31"]);
  await recarregar("m2", { ...teste, dataServico: "2026-09-11", proximaRecarga: "2027-09-30", visto: d });
  d = await ler();
  assert.deepEqual([d.ultimoTesteHidrostatico, d.proximoTesteHidrostatico, d.ultimaRecarga, d.proximaRecarga],
    ["2026-09-11", "2031-09-30", "2026-09-11", "2027-09-30"]);
  assert.equal((await manut("m2")).proximaRecarga, "2027-09-30");
});

test("nível 1 não muda o extintor nem gera histórico", async () => {
  const antes = await ler();
  await recarregar("m1", { tipo: "nivel1", proximaData: null });
  assert.deepEqual(await ler(), antes);
  assert.deepEqual([(await sub("manutencoes")).length, (await sub("historico")).length], [1, 0]);
});

test("recarga com as datas que já estavam na ficha: grava sem histórico", async () => {
  await recarregar("m1", { dataServico: "2025-08-31", proximaData: "2026-08-31" });
  assert.deepEqual([(await sub("manutencoes")).length, (await sub("historico")).length], [1, 0]);
});

test("em manutenção só volta para ativo se pedido", async () => {
  await mudar(BASE, { situacao: "em_manutencao" });
  await recarregar("m1", { visto: await ler() });
  assert.equal((await ler()).situacao, "em_manutencao");
  const pedido = { tipo: "nivel1", proximaData: null, voltarAtivo: true, visto: await ler() } as const;
  await recarregar("m2", pedido);
  assert.equal((await ler()).situacao, "ativo");
  assert.deepEqual((await hist("m2")).alteracoes, [{ campo: "situacao", valorAntigo: "em_manutencao", valorNovo: "ativo" }]);
  await recarregar("m2", pedido);
  await falha(recarregar("m2", { ...pedido, voltarAtivo: false }), "ja_existe");
});

test("manutenção recusada não grava nada", async () => {
  const antes = await ler();
  const amanha = somarDias(dataLocal(), 1);
  for (const extra of [
    { registradoPor: " " }, { dataServico: "" }, { dataServico: "2026-02-30" }, { dataServico: amanha, proximaData: "2099-01-01" },
    { proximaData: null }, { proximaData: "2027-02-30" }, { proximaData: "2026-09-10" }, { proximaData: "2026-01-01" },
    { tipo: "nivel1" }, { tipo: "substituicao" as "nivel1", proximaData: null }, { tipo: "outro" as "nivel1" },
    { proximaRecarga: "2027-09-30" }, { tipo: "nivel3_teste_hidrostatico", proximaData: null },
    { tipo: "nivel3_teste_hidrostatico", proximaRecarga: "2026-09-10" },
  ] as Partial<PedidoManutencao>[]) await falha(recarregar("m1", extra), "invalido");
  await falha(recarregar("m1", { codigo: "EXT-404" }), "nao_encontrado");
  assert.deepEqual(await ler(), antes);
  await mudar(BASE, { situacao: "fora_de_uso" });
  await falha(recarregar("m1", { visto: await ler(), voltarAtivo: true }), "invalido");
  await falha(recarregar("m1", { tipo: "nivel1", proximaData: null }), "invalido");
  assert.equal((await sub("manutencoes")).length, 0);
});

test("conflito: também quando o valor pedido é igual ao visto, mas a ficha mudou", async () => {
  await mudar(BASE, { proximaRecarga: "2029-01-31" });
  const e = await falha(recarregar("m1"), "conflito");
  assert.deepEqual(e.atuais, { ultimaRecarga: "2025-08-31", proximaRecarga: "2029-01-31" });
  await falha(recarregar("m1", { dataServico: "2025-08-31", proximaData: "2026-08-31" }), "conflito");
  assert.equal((await sub("manutencoes")).length, 0);
  assert.equal((await ler()).proximaRecarga, "2029-01-31");
});

test("repetir com o mesmo id não duplica; com outros dados avisa", async () => {
  await recarregar("m1");
  const antes = await ler();
  await recarregar("m1");
  assert.deepEqual(await ler(), antes);
  await falha(recarregar("m1", { proximaData: "2028-09-30" }), "ja_existe");
  await falha(recarregar("m1", { numeroOS: "9" }), "ja_existe");
  assert.deepEqual([(await sub("manutencoes")).length, (await sub("historico")).length], [1, 1]);
});

test("simultâneas: o mesmo envio vale uma vez, e envios diferentes dão conflito", async () => {
  await Promise.all([recarregar("m1"), recarregar("m1", {}, como("tecnico"))]);
  assert.deepEqual([(await sub("manutencoes")).length, (await sub("historico")).length], [1, 1]);
  const visto = await ler();
  const r = await Promise.allSettled([
    recarregar("m2", { visto, proximaData: "2028-01-31" }),
    recarregar("m3", { visto, proximaData: "2029-01-31" }, adm, "admin"),
  ]);
  const ruins = r.filter((x) => x.status === "rejected");
  assert.equal(ruins.length, 1);
  assert.equal(ruins[0].reason.motivo, "conflito", String(ruins[0].reason));
  assert.equal((await sub("manutencoes")).length, 2);
});

test("substituir: novo no local do antigo, sem copiar datas nem inspeção; antigo fora de uso com registros", async () => {
  const antes = await ler();
  assert.equal(await substituir("m1", { numeroOS: "5" }), "EXT-003");
  const n = await ler("EXT-003");
  assert.deepEqual([n.localId, n.localDescricao, n.situacao, n.tipo, n.carga], ["l1", "Entrada", "ativo", "co2", 6]);
  assert.deepEqual([n.ultimaRecarga, n.proximaRecarga, n.patrimonio, n.situacaoInspecao, n.ultimoHistoricoId], [null, "2027-09-30", null, null, null]);
  const { situacao, ultimoHistoricoId, atualizadoEm, ...resto } = await ler();
  assert.deepEqual([situacao, ultimoHistoricoId], ["fora_de_uso", "m1"]);
  assert.ok(atualizadoEm);
  for (const [c, v] of Object.entries(resto)) assert.deepEqual(v, antes[c as keyof Extintor], c);
  const m = await manut("m1");
  assert.deepEqual([m.tipo, m.novoCodigo, m.numeroOS, m.proximaData], ["substituicao", "EXT-003", "5", null]);
  assert.equal((await hist("m1")).origem, "manutencao");
  await falha(substituir("m2", { visto: await ler() as Extintor }), "invalido");
  assert.equal((await codigos()).length, 3);
});

test("substituir levando o antigo para outro local", async () => {
  await falha(substituir("m1", { destino: { localId: "l1", localDescricao: "Outra porta" } }), "invalido");
  await falha(substituir("m1", { destino: { localId: "sumiu" } }), "nao_encontrado");
  assert.equal(await substituir("m1", { destino: { localId: "l2" } }), "EXT-003");
  const d = await ler();
  assert.deepEqual([d.localId, d.localDescricao, d.situacao, d.proximaRecarga], ["l2", null, "ativo", "2026-08-31"]);
  assert.equal((await ler("EXT-003")).localId, "l1");
});

test("substituição recusada não grava nada", async () => {
  await falha(substituir("m1", { codigos: [] }), "invalido");
  await falha(substituir("m1", { registradoPor: "" }), "invalido");
  await falha(substituir("m1", { novo: { tipo: "co2", proximaRecarga: "2027-02-30" } }), "invalido");
  await falha(substituir("m1", { novo: { tipo: "x" as "co2" } }), "invalido");
  // O antigo mudou de lugar depois de a tela abrir: o novo não pode ir para o local errado.
  await mudar(BASE, { localId: "l2" });
  const e = await falha(substituir("m1"), "conflito");
  assert.equal(e.atuais?.localId, "l2");
  assert.deepEqual(await codigos(), ["EXT-001", "EXT-002"]);
  assert.equal((await sub("manutencoes")).length, 0);
});

test("repetir a substituição devolve o mesmo código, sem criar outro cilindro", async () => {
  assert.equal(await substituir("m1"), "EXT-003");
  assert.equal(await substituir("m1"), "EXT-003");
  assert.equal(await substituir("m1", { codigos: await codigos() }), "EXT-003");
  await falha(substituir("m1", { novo: { tipo: "agua" } }), "ja_existe");
  await falha(substituir("m1", { destino: { localId: "l2" } }), "ja_existe");
  assert.equal((await codigos()).length, 3);
});

test("tag ocupada: usa a próxima livre e não toca na existente", async () => {
  await cadastrarExtintor(tec, { ...BASE, codigo: "3" }, "tecnico");
  const antes = await ler("EXT-003");
  assert.equal(await substituir("m1"), "EXT-004");
  assert.deepEqual(await ler("EXT-003"), antes);
});

test("substituições simultâneas: o mesmo envio, o mesmo antigo e antigos diferentes", async () => {
  assert.deepEqual(await Promise.all([substituir("m1"), substituir("m1", {}, como("tecnico"))]), ["EXT-003", "EXT-003"]);
  assert.equal((await codigos()).length, 3);

  const lista = await codigos();
  await cadastrarExtintor(tec, { ...BASE, codigo: "10" }, "tecnico");
  const r = await Promise.allSettled([
    substituir("a", { codigo: "EXT-002", codigos: lista }),
    substituir("b", { codigo: "EXT-002", codigos: lista }, adm, "admin"),
  ]);
  const ruins = r.filter((x) => x.status === "rejected");
  assert.equal(ruins.length, 1);
  assert.equal(ruins[0].reason.motivo, "invalido", String(ruins[0].reason));
  assert.equal((await codigos()).length, 5);

  // Cadastro e substituições de antigos diferentes disputando a mesma tag.
  await cadastrarExtintor(tec, { ...BASE, codigo: "11" }, "tecnico");
  const todos = await codigos();
  const [x, y, c] = await Promise.allSettled([
    substituir("x", { codigo: "EXT-010", codigos: todos }),
    substituir("y", { codigo: "EXT-011", codigos: todos }, adm, "admin"),
    cadastrarExtintor(como("tecnico"), { ...BASE, codigo: "12" }, "tecnico"),
  ]);
  assert.ok(x.status === "fulfilled" && y.status === "fulfilled", JSON.stringify([x, y]));
  assert.notEqual(x.value, y.value);
  if (c.status === "rejected") assert.equal(c.reason.motivo, "ja_existe");
  else assert.ok(![x.value, y.value].includes("EXT-012"));
  assert.deepEqual([(await manut("x", "EXT-010")).novoCodigo, (await manut("y", "EXT-011")).novoCodigo], [x.value, y.value]);
});

test("exportação: manutenções dos extintores pedidos e inspeções do mês", async () => {
  await recarregar("m1");
  await recarregar("m2", { tipo: "nivel1", proximaData: null });
  await recarregar("m3", { codigo: "EXT-002" });
  assert.deepEqual((await manutencoesDe(tec, ["EXT-001", "EXT-002"])).map((m) => [m.codigo, m.id]),
    [["EXT-001", "m1"], ["EXT-001", "m2"], ["EXT-002", "m3"]]);
  assert.deepEqual((await manutencoesDe(tec, ["EXT-002"])).map((m) => m.id), ["m3"]);
  await assert.rejects(manutencoesDe(env.unauthenticatedContext().firestore() as unknown as Firestore, ["EXT-001"]));

  const inspecionar = (id: string) => registrarInspecao(tec, {
    id, codigo: "EXT-001", checklist: { ...CHECK, lacre: "ok" }, inspecionadoPor: "Pessoa Teste", uid: "tecnico", visto: {}, novo: {},
  });
  await inspecionar("i1");
  await inspecionar("i2");
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc("extintores/EXT-001/inspecoes/velha").set({ data: Timestamp.fromMillis(1_700_000_000_000) });
  });
  const lista = [await ler(), await ler("EXT-002")];
  assert.deepEqual((await inspecoesDoMes(tec, lista, new Date())).map((i) => [i.codigo, i.id]), [["EXT-001", "i1"], ["EXT-001", "i2"]]);
  const agora = new Date();
  assert.deepEqual(await inspecoesDoMes(tec, lista, new Date(agora.getFullYear(), agora.getMonth() + 1, 1)), []);
});
