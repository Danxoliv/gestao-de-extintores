import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection, doc, getDoc, getDocs, setDoc, setLogLevel, updateDoc,
  type Firestore,
} from "firebase/firestore";
import { lerConfig, salvarConfig } from "../lib/config.ts";
import { cadastrarExtintor, excluirExtintor } from "../lib/extintores.ts";
import { alterarExtintor, desfazer } from "../lib/historico.ts";
import { marcarRevisado, registrarInspecao, rotuloItem, type PedidoInspecao } from "../lib/inspecao.ts";
import { criarLocal, editarLocal, excluirLocal } from "../lib/locais.ts";
import { registrarManutencao } from "../lib/manutencao.ts";
import type { CamposExtintor, Checklist, Extintor, Historico, Inspecao } from "../lib/tipos.ts";
import { ErroDados, type MotivoErro } from "../lib/validar.ts";

const EXT = "extintores/EXT-001";
const QUEM = { codigo: "EXT-001", alteradoPor: "Pessoa Teste", uid: "tecnico" };
const BASE: CamposExtintor = {
  localId: "l1", localDescricao: "Entrada", tipo: "pqs_abc", situacao: "ativo", carga: 4,
  ultimaRecarga: "2026-08-31", proximaRecarga: "2027-08-31",
};
let env: RulesTestEnvironment;
let tec: Firestore;
let adm: Firestore;

const como = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const ler = async () => (await getDoc(doc(tec, EXT))).data() as Extintor;
const historicos = async () => (await getDocs(collection(tec, EXT, "historico"))).docs;
const item = async (id: string | null) => (await getDoc(doc(tec, EXT, "historico", id!))).data() as Historico;
const mudar = (visto: Partial<CamposExtintor>, novo: Partial<CamposExtintor>, db = tec) => alterarExtintor(db, { ...QUEM, uid: db === adm ? "admin" : "tecnico", visto, novo });
const CHECK: Checklist = { lacre: "ok", pressao: "ok", partes: "nao_se_aplica", cilindro: "ok", instrucoes: "ok", sinalizacao: "ok" };
const inspecionar = (id: string, extra: Partial<PedidoInspecao> = {}, db = tec) =>
  registrarInspecao(db, { id, codigo: "EXT-001", checklist: CHECK, inspecionadoPor: " Pessoa Teste ", uid: "tecnico", visto: BASE, novo: {}, ...extra });
const inspecoes = async () => (await getDocs(collection(tec, EXT, "inspecoes"))).docs;
const lerInspecao = async (id: string) => (await getDoc(doc(tec, EXT, "inspecoes", id))).data() as Inspecao;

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
});

test("cadastro grava os campos padrão, sem undefined", async () => {
  const d = await ler();
  assert.equal(d.codigo, "EXT-001");
  assert.equal(d.ultimoHistoricoId, null);
  assert.equal(d.patrimonio, null);
  assert.equal(d.atualizadoPor, "tecnico");
  assert.ok(d.criadoEm);
});

test("cadastro repetido é recusado e o original não muda", async () => {
  const antes = await ler();
  for (const codigo of ["1", "EXT-001"])
    await falha(cadastrarExtintor(adm, { ...BASE, codigo, tipo: "co2" }, "admin"), "ja_existe");
  assert.deepEqual(await ler(), antes);
});

test("cadastros simultâneos do mesmo código: só um vale", async () => {
  const r = await Promise.allSettled([tec, adm].map((db, i) => cadastrarExtintor(db, { ...BASE, codigo: "2" }, ["tecnico", "admin"][i])));
  const ruins = r.filter((x) => x.status === "rejected");
  assert.equal(ruins.length, 1);
  assert.equal(ruins[0].reason.motivo, "ja_existe", String(ruins[0].reason));
});

test("cadastro inválido", async () => {
  await falha(cadastrarExtintor(tec, { ...BASE, codigo: "abc" }, "tecnico"), "invalido");
  await falha(cadastrarExtintor(tec, { ...BASE, codigo: "2", proximaRecarga: "2027-02-31" }, "tecnico"), "invalido");
  await falha(cadastrarExtintor(tec, { ...BASE, codigo: "2", localId: "sumiu" }, "tecnico"), "nao_encontrado");
});

test("edição grava só o que mudou, com histórico", async () => {
  const id = await mudar(await ler(), { ...BASE, proximaRecarga: "2028-08-31", patrimonio: "123" });
  const d = await ler();
  assert.equal(d.proximaRecarga, "2028-08-31");
  assert.equal(d.ultimoHistoricoId, id);
  const h = await item(id);
  assert.equal(h.alteradoPor, "Pessoa Teste");
  assert.equal(h.origem, "edicao");
  assert.deepEqual(h.alteracoes, [
    { campo: "proximaRecarga", valorAntigo: "2027-08-31", valorNovo: "2028-08-31" },
    { campo: "patrimonio", valorAntigo: null, valorNovo: "123" },
  ]);
});

test("sem mudança real não grava nada", async () => {
  const antes = await ler();
  assert.equal(await mudar(antes, { ...BASE, patrimonio: undefined, fabricante: "", seloInmetro: null }), null);
  assert.deepEqual(await ler(), antes);
  assert.equal((await historicos()).length, 0);
});

test("alteração recusada: sem nome, campo proibido, data irreal, extintor ou local inexistente", async () => {
  const antes = await ler();
  const novo = { proximaRecarga: "2028-08-31" };
  await falha(alterarExtintor(tec, { ...QUEM, alteradoPor: "  ", visto: antes, novo }), "invalido");
  await falha(mudar(antes, { codigo: "EXT-009" } as Partial<CamposExtintor>), "invalido");
  await falha(mudar(antes, { proximaRecarga: "2027-02-31" }), "invalido");
  await falha(mudar(antes, { localId: "sumiu" }), "nao_encontrado");
  await falha(alterarExtintor(tec, { ...QUEM, codigo: "EXT-404", visto: antes, novo }), "nao_encontrado");
  assert.deepEqual(await ler(), antes);
});

test("duas edições simultâneas do mesmo campo: uma falha com conflito", async () => {
  const visto = await ler();
  const r = await Promise.allSettled([
    mudar(visto, { proximaRecarga: "2028-01-31" }, tec),
    mudar(visto, { proximaRecarga: "2029-01-31" }, adm),
  ]);
  const ruins = r.filter((x) => x.status === "rejected");
  assert.equal(ruins.length, 1);
  assert.equal(ruins[0].reason.motivo, "conflito", String(ruins[0].reason));
  assert.equal((await historicos()).length, 1);
  assert.equal(ruins[0].reason.atuais.proximaRecarga, (await ler()).proximaRecarga);
});

test("edições de campos diferentes convivem", async () => {
  const visto = await ler();
  await Promise.all([mudar(visto, { proximaRecarga: "2028-01-31" }, tec), mudar(visto, { patrimonio: "9" }, adm)]);
  const d = await ler();
  assert.deepEqual([d.proximaRecarga, d.patrimonio], ["2028-01-31", "9"]);
  assert.equal((await historicos()).length, 2);
});

test("descrição do local não é gravada sobre um local que mudou", async () => {
  const visto = await ler();
  await mudar(visto, { localId: "l2" });
  await falha(mudar(visto, { localDescricao: "Perto da porta" }), "conflito");
});

test("trocar de local mantém código, datas e inspeções", async () => {
  await inspecionar("i1");
  const antes = await ler();
  const id = await mudar(antes, { localId: "l2", localDescricao: null });
  const { localId, localDescricao, ultimoHistoricoId, atualizadoEm, ...resto } = await ler();
  assert.deepEqual([localId, localDescricao, ultimoHistoricoId], ["l2", null, id]);
  assert.ok(atualizadoEm);
  for (const [c, v] of Object.entries(resto)) assert.deepEqual(v, antes[c as keyof Extintor], c);
  assert.deepEqual((await item(id)).alteracoes[0], { campo: "localId", valorAntigo: "l1", valorNovo: "l2" });
  assert.ok((await getDoc(doc(tec, EXT, "inspecoes/i1"))).exists());
});

test("desfazer restaura o valor como nova alteração", async () => {
  const id = await mudar(await ler(), { proximaRecarga: "2028-08-31", patrimonio: "123" });
  await desfazer(tec, { ...QUEM, item: await item(id), tela: await ler() });
  const d = await ler();
  assert.deepEqual([d.proximaRecarga, d.patrimonio], ["2027-08-31", null]);
  assert.equal((await historicos()).length, 2);
});

test("desfazer após outra alteração: conflito, e forçar só vale para o que foi confirmado", async () => {
  const h1 = await item(await mudar(await ler(), { proximaRecarga: "2028-08-31" }));
  await mudar(await ler(), { proximaRecarga: "2029-08-31" });
  const e = await falha(desfazer(tec, { ...QUEM, item: h1, tela: await ler() }), "conflito");
  assert.deepEqual(e.atuais, { proximaRecarga: "2029-08-31" });

  // Mudou de novo depois da confirmação: a força não passa por cima.
  await mudar(await ler(), { proximaRecarga: "2030-08-31" });
  const e2 = await falha(desfazer(tec, { ...QUEM, item: h1, tela: await ler(), forcarSobre: e.atuais }), "conflito");
  assert.equal((await ler()).proximaRecarga, "2030-08-31");

  const id = await desfazer(tec, { ...QUEM, item: h1, tela: await ler(), forcarSobre: e2.atuais });
  assert.equal((await ler()).proximaRecarga, "2027-08-31");
  assert.deepEqual((await item(id)).alteracoes, [{ campo: "proximaRecarga", valorAntigo: "2030-08-31", valorNovo: "2027-08-31" }]);
});

test("inspeção sem mudança de data: não gera histórico nem mexe em datasParaRevisar", async () => {
  assert.equal(await inspecionar("i1", { novo: { proximaRecarga: "2027-08-31", ultimaRecarga: " 2026-08-31 " } }), "ok");
  const d = await ler();
  assert.deepEqual([d.situacaoInspecao, d.ultimaInspecaoId, d.datasParaRevisar, d.atualizadoPor], ["ok", "i1", false, "tecnico"]);
  assert.equal((await historicos()).length, 0);
  const { data, ...resto } = await lerInspecao("i1");
  assert.deepEqual(data, d.ultimaInspecao);
  assert.deepEqual(resto, {
    uid: "tecnico", inspecionadoPor: "Pessoa Teste", checklist: CHECK, resultado: "ok", observacao: null,
    datasAlteradas: null, datasAnteriores: null,
  });

  await inspecionar("i2", { novo: { proximaRecarga: "2028-08-31" } });
  await inspecionar("i3", { visto: await ler() });
  assert.equal((await ler()).datasParaRevisar, true);
});

test("inspeção que muda datas: histórico, antes e depois, e lista de revisão", async () => {
  await inspecionar("i1", { visto: await ler(), novo: { ultimaRecarga: "2026-08-31", proximaRecarga: "2028-08-31", proximoTesteHidrostatico: "2030-01-31" } });
  const d = await ler();
  assert.deepEqual([d.proximaRecarga, d.proximoTesteHidrostatico, d.datasParaRevisar], ["2028-08-31", "2030-01-31", true]);
  const i = await lerInspecao("i1");
  assert.deepEqual(i.datasAlteradas, { proximaRecarga: "2028-08-31", proximoTesteHidrostatico: "2030-01-31" });
  assert.deepEqual(i.datasAnteriores, { proximaRecarga: "2027-08-31", proximoTesteHidrostatico: null });
  const h = await item(d.ultimoHistoricoId!);
  assert.deepEqual([h.origem, h.alteradoPor, h.alteracoes.length], ["inspecao", "Pessoa Teste", 2]);

  await marcarRevisado(tec, "EXT-001", "tecnico", d.ultimoHistoricoId);
  const { datasParaRevisar, atualizadoEm, ...resto } = await ler();
  assert.equal(datasParaRevisar, false);
  assert.ok(atualizadoEm);
  for (const [c, v] of Object.entries(resto)) assert.deepEqual(v, d[c as keyof Extintor], c);
});

test("inspeção com problema deixa o extintor em atenção e exige observação", async () => {
  const checklist: Checklist = { ...CHECK, lacre: "problema" };
  await falha(inspecionar("i1", { checklist, observacao: "  " }), "invalido");
  assert.equal(await inspecionar("i1", { checklist, observacao: "Lacre rompido" }), "atencao");
  assert.equal((await ler()).situacaoInspecao, "atencao");
  assert.equal(await inspecionar("i2"), "ok");
  assert.equal((await ler()).situacaoInspecao, "ok");
});

test("inspeção recusada não grava nada", async () => {
  const antes = await ler();
  await falha(inspecionar("i1", { checklist: { lacre: "ok" } }), "invalido");
  await falha(inspecionar("i1", { checklist: { ...CHECK, lacre: "toString" as "ok" } }), "invalido");
  await falha(inspecionar("i1", { inspecionadoPor: " " }), "invalido");
  await falha(inspecionar("i1", { novo: { tipo: "co2" } as object }), "invalido");
  await falha(inspecionar("i1", { novo: { proximaRecarga: "2028-02-31" } }), "invalido");
  await falha(inspecionar("i1", { codigo: "EXT-404" }), "nao_encontrado");
  assert.deepEqual(await ler(), antes);

  await mudar(BASE, { proximaRecarga: "2029-01-31" });
  const e = await falha(inspecionar("i1", { novo: { proximaRecarga: "2028-08-31" } }), "conflito");
  assert.deepEqual(e.atuais, { proximaRecarga: "2029-01-31" });
  assert.equal((await ler()).ultimaInspecaoId, undefined);
  assert.equal((await inspecoes()).length, 0);
  assert.equal((await historicos()).length, 1);

  await mudar(BASE, { situacao: "fora_de_uso" });
  await falha(inspecionar("i1"), "invalido");
  assert.equal((await inspecoes()).length, 0);
});

test("repetir a inspeção com o mesmo id não duplica", async () => {
  const pedido = { novo: { proximaRecarga: "2028-08-31" }, observacao: "Trocada" };
  await inspecionar("i1", pedido);
  const antes = await ler();
  assert.equal(await inspecionar("i1", pedido), "ok");
  assert.deepEqual(await ler(), antes);
  // Mesmo id com outros dados: avisa, em vez de fingir que gravou.
  await falha(inspecionar("i1", { ...pedido, novo: { proximaRecarga: "2029-08-31" } }), "ja_existe");
  await falha(inspecionar("i1", { ...pedido, checklist: { ...CHECK, partes: "ok" } }), "ja_existe");
  assert.deepEqual([(await inspecoes()).length, (await historicos()).length], [1, 1]);
});

test("envio duplo simultâneo da mesma inspeção: os dois terminam bem e só uma é gravada", async () => {
  const pedido = { novo: { proximaRecarga: "2028-08-31" } };
  assert.deepEqual(await Promise.all([inspecionar("i1", pedido), inspecionar("i1", pedido, como("tecnico"))]), ["ok", "ok"]);
  assert.deepEqual([(await inspecoes()).length, (await historicos()).length], [1, 1]);
});

test("rótulo do manômetro vira peso só em CO2", () => {
  assert.equal(rotuloItem("pressao", "co2"), "Peso dentro da tolerância");
  assert.equal(rotuloItem("pressao", "pqs_abc"), "Ponteiro do manômetro na faixa verde");
  assert.equal(rotuloItem("lacre", "co2"), "Lacre inteiro");
});

test("excluir extintor: só admin e só sem registros", async () => {
  await assertFails(excluirExtintor(tec, "EXT-001"));
  await excluirExtintor(adm, "EXT-001");
  assert.equal(await ler(), undefined);
  await falha(excluirExtintor(adm, "EXT-001"), "nao_encontrado");

  await cadastrarExtintor(tec, { ...BASE, codigo: "1" }, "tecnico");
  await mudar(BASE, { patrimonio: "1" });
  await falha(excluirExtintor(adm, "EXT-001"), "tem_registros");

  await cadastrarExtintor(tec, { ...BASE, codigo: "2" }, "tecnico");
  await registrarManutencao(tec, {
    id: "m1", codigo: "EXT-002", tipo: "nivel1", dataServico: "2026-01-10", registradoPor: "Pessoa Teste", uid: "tecnico", visto: BASE,
  });
  await falha(excluirExtintor(adm, "EXT-002"), "tem_registros");
});

test("locais: criar, editar e excluir", async () => {
  const id = await criarLocal(tec, { nome: " Portaria ", tipo: "ponto", setor: undefined });
  const lerLocal = async () => (await getDoc(doc(tec, "locais", id))).data();
  assert.deepEqual(await lerLocal(), { nome: "Portaria", tipo: "ponto", unidade: null, setor: null, observacao: null });
  await editarLocal(tec, id, { nome: "Recepção", tipo: "ponto", setor: "A" }, { nome: "Portaria", tipo: "ponto" });
  assert.equal((await lerLocal())?.setor, "A");
  await falha(criarLocal(tec, { nome: " ", tipo: "ponto" }), "invalido");

  await assertFails(excluirLocal(tec, id));
  await excluirLocal(adm, id);
  assert.equal(await lerLocal(), undefined);
  await falha(excluirLocal(adm, "l1"), "em_uso");
  assert.ok((await getDoc(doc(tec, "locais/l1"))).exists());
});

test("config: padrões, gravação só do admin e sem apagar os outros campos", async () => {
  assert.deepEqual(await lerConfig(tec), { nomeApp: null, logoUrl: null, nomesEquipe: [], diasAviso: 30 });
  const PADRAO = { nomesEquipe: [], diasAviso: 30 };
  await assertFails(salvarConfig(tec, { nomesEquipe: [], diasAviso: 10 }, PADRAO));
  await setDoc(doc(adm, "config/app"), { nomeApp: "App" });
  await salvarConfig(adm, { nomesEquipe: [" Ana ", "", "Ana", "Bia"], diasAviso: 45 }, PADRAO);
  assert.deepEqual(await lerConfig(tec), { nomeApp: "App", logoUrl: null, nomesEquipe: ["Ana", "Bia"], diasAviso: 45 });
  await falha(salvarConfig(adm, { nomesEquipe: [], diasAviso: NaN }, PADRAO), "invalido");
});

test("alterar não depende de o documento ter todos os campos", async () => {
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore() as unknown as Firestore, EXT), { patrimonio: "" }));
  const id = await mudar(BASE, { patrimonio: "7" });
  assert.deepEqual((await item(id)).alteracoes, [{ campo: "patrimonio", valorAntigo: null, valorNovo: "7" }]);
});

test("cadastro: resposta perdida não vira \"já cadastrado\" para quem gravou", async () => {
  assert.equal(await cadastrarExtintor(tec, { ...BASE, codigo: "1" }, "tecnico"), "EXT-001");
  // Outra pessoa, outros dados, ou já com registros: continua recusado.
  await falha(cadastrarExtintor(adm, { ...BASE, codigo: "1" }, "admin"), "ja_existe");
  await falha(cadastrarExtintor(tec, { ...BASE, codigo: "1", carga: 6 }, "tecnico"), "ja_existe");
  await inspecionar("i1");
  await falha(cadastrarExtintor(tec, { ...BASE, codigo: "1" }, "tecnico"), "ja_existe");
});

test("alteração: a transação repetida com o mesmo id de histórico dá certo sem gravar de novo", async () => {
  const pedido = { ...QUEM, visto: BASE, novo: { proximaRecarga: "2028-08-31" }, historicoId: "h1" };
  assert.equal(await alterarExtintor(tec, pedido), "h1");
  assert.equal(await alterarExtintor(tec, pedido), "h1");
  assert.equal((await historicos()).length, 1);
  assert.equal((await item("h1")).uid, "tecnico");
});

test("marcar como revisado: recusa se as datas mudaram depois do que a pessoa viu", async () => {
  await inspecionar("i1", { novo: { proximaRecarga: "2028-08-31" } });
  const visto = (await ler()).ultimoHistoricoId;
  await mudar(await ler(), { proximaRecarga: "2029-08-31" });
  const e = await falha(marcarRevisado(tec, "EXT-001", "tecnico", visto), "conflito");
  assert.equal(e.message, "As datas mudaram de novo. Confira antes de marcar.");
  assert.equal((await ler()).datasParaRevisar, true);
});

test("local: a edição não passa por cima do que outra pessoa mudou", async () => {
  const visto = { nome: "Local 1", tipo: "ponto" as const };
  await editarLocal(tec, "l1", { ...visto, setor: "A" }, visto);
  const e = await falha(editarLocal(adm, "l1", { ...visto, nome: "Portaria" }, visto), "conflito");
  assert.match(e.message, /Setor/);
  assert.equal((await getDoc(doc(tec, "locais/l1"))).data()?.nome, "Local 1");
  // Repetir o que já foi gravado (resposta perdida) não é conflito.
  await editarLocal(tec, "l1", { ...visto, setor: "A" }, visto);
});

test("config: não apaga nomes adicionados depois de a tela abrir", async () => {
  const aberto = { nomesEquipe: [], diasAviso: 30 };
  await salvarConfig(adm, { nomesEquipe: ["Ana"], diasAviso: 30 }, aberto);
  await falha(salvarConfig(adm, { nomesEquipe: ["Bia"], diasAviso: 30 }, aberto), "conflito");
  assert.deepEqual((await lerConfig(tec)).nomesEquipe, ["Ana"]);
  await salvarConfig(adm, { nomesEquipe: ["Ana"], diasAviso: 30 }, aberto);
});

test("desfazer a descrição depois de trocar de local pede confirmação", async () => {
  const limpou = await item(await mudar(await ler(), { localDescricao: null }));
  await mudar(await ler(), { localId: "l2" });
  const e = await falha(desfazer(tec, { ...QUEM, item: limpou, tela: await ler() }), "conflito");
  assert.deepEqual(e.atuais, { localDescricao: null, localId: "l2" });
  assert.equal((await ler()).localDescricao, null);
  await desfazer(tec, { ...QUEM, item: limpou, tela: await ler(), forcarSobre: e.atuais });
  assert.equal((await ler()).localDescricao, "Entrada");
});

test("desfazer a troca de local depois de escrever a descrição pede confirmação", async () => {
  await mudar(await ler(), { localDescricao: null });
  const trocou = await item(await mudar(await ler(), { localId: "l2" }));
  await mudar(await ler(), { localDescricao: "Porta" });
  await falha(desfazer(tec, { ...QUEM, item: trocou, tela: await ler() }), "conflito");
  assert.equal((await ler()).localId, "l2");
});

test("desfazer só a descrição: o local precisa ser o da tela; ida e volta não pede confirmação", async () => {
  const limpou = await item(await mudar(await ler(), { localDescricao: null }));
  const tela = await ler();
  await mudar(tela, { localId: "l2" });
  await falha(desfazer(tec, { ...QUEM, item: limpou, tela }), "conflito");
  await mudar(await ler(), { localId: "l1" });
  await desfazer(tec, { ...QUEM, item: limpou, tela: await ler() });
  assert.equal((await ler()).localDescricao, "Entrada");
});

test("inspeção disputando com \"fora de uso\": a recusa explica o motivo", async () => {
  for (let n = 0; n < 5; n++) {
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore() as unknown as Firestore, EXT), { situacao: "ativo" }));
    const [, r] = await Promise.allSettled([mudar(await ler(), { situacao: "fora_de_uso" }, adm), inspecionar(`i${n}`)]);
    if (r.status === "rejected") assert.equal(r.reason.motivo, "invalido", String(r.reason));
  }
});

test("texto acima do limite é recusado com mensagem, não com \"sem permissão\"", async () => {
  await falha(criarLocal(tec, { nome: "a".repeat(201), tipo: "ponto" }), "invalido");
  await falha(mudar(await ler(), { patrimonio: "a".repeat(2001) }), "invalido");
  await falha(salvarConfig(adm, { nomesEquipe: ["a".repeat(201)], diasAviso: 30 }, { nomesEquipe: [], diasAviso: 30 }), "invalido");
});
