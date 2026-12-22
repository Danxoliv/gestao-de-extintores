import { after, before, beforeEach, test } from "node:test";
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection, deleteDoc, deleteField, doc, getDoc, getDocs, serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, writeBatch,
  type Firestore,
} from "firebase/firestore";

type Dados = Record<string, unknown>;

const EXT = "extintores/EXT-001";
const CRIADO = Timestamp.fromMillis(1_700_000_000_000);
let env: RulesTestEnvironment;

const extintor = (codigo: string, extra: Dados = {}): Dados => ({
  codigo, localId: "l1", tipo: "pqs_abc", situacao: "ativo", situacaoInspecao: null,
  proximaRecarga: "2027-08-31", proximoTesteHidrostatico: null, datasParaRevisar: false,
  ultimoHistoricoId: null, criadoEm: serverTimestamp(), atualizadoEm: serverTimestamp(), atualizadoPor: "tecnico", ...extra,
});
const historico = (extra: Dados = {}): Dados => ({
  data: serverTimestamp(), alteradoPor: "Pessoa Teste", origem: "edicao",
  alteracoes: [{ campo: "proximaRecarga", valorAntigo: "2027-08-31", valorNovo: "2028-08-31" }], ...extra,
});
const checklist = (extra: Dados = {}): Dados => ({
  lacre: "ok", pressao: "ok", partes: "nao_se_aplica", cilindro: "ok", instrucoes: "ok", sinalizacao: "ok", ...extra,
});
const inspecao = (extra: Dados = {}): Dados => ({
  data: serverTimestamp(), uid: "tecnico", inspecionadoPor: "Pessoa Teste", checklist: checklist(),
  resultado: "ok", observacao: null, datasAlteradas: null, datasAnteriores: null, ...extra,
});
const RECARGA = { ultimaRecarga: "2026-08-01", proximaRecarga: "2028-08-31" };
const manutencao = (extra: Dados = {}): Dados => ({
  data: serverTimestamp(), uid: "tecnico", registradoPor: "Pessoa Teste", tipo: "nivel2_recarga",
  dataServico: "2026-08-01", proximaData: "2028-08-31", ...extra,
});
const camposInspecao = (extra: Dados = {}): Dados => ({
  ultimaInspecao: serverTimestamp(), ultimaInspecaoId: "i1", situacaoInspecao: "ok", ...extra,
});

const uidDe = new WeakMap<Firestore, string>();
const como = (uid: string) => {
  const db = env.authenticatedContext(uid).firestore() as unknown as Firestore;
  uidDe.set(db, uid);
  return db;
};
/** O que o app manda em toda gravação do extintor. */
const carimbo = (db: Firestore): Dados => ({ atualizadoPor: uidDe.get(db) ?? "x", atualizadoEm: serverTimestamp() });
const anonimo = () => env.unauthenticatedContext().firestore() as unknown as Firestore;

/** Altera o EXT-001 e cria o histórico h1 no mesmo lote. */
function alterar(db: Firestore, mudanca: Dados = {}, hist: Dados = {}, id = "h1") {
  const b = writeBatch(db);
  b.update(doc(db, EXT), { ...carimbo(db), proximaRecarga: "2028-08-31", ultimoHistoricoId: id, ...mudanca });
  b.set(doc(db, EXT, "historico", id), historico(hist));
  return b.commit();
}
/** Atualiza os campos de inspeção do EXT-001 e cria a inspeção no mesmo lote. */
function inspecionar(db: Firestore, mudanca: Dados = {}, insp: Dados = {}, id = "i1") {
  const b = writeBatch(db);
  b.update(doc(db, EXT), camposInspecao({ ...carimbo(db), ultimaInspecaoId: id, ...mudanca }));
  b.set(doc(db, EXT, "inspecoes", id), inspecao(insp));
  return b.commit();
}
/** Inspeção i1 que também muda uma data, com o histórico h1: o lote com mais consultas às regras. */
function inspecionarComDatas(db: Firestore, mudanca: Dados = {}, insp: Dados = {}) {
  const b = writeBatch(db);
  b.update(doc(db, EXT), camposInspecao({ ...carimbo(db), proximaRecarga: "2028-08-31", datasParaRevisar: true, ultimoHistoricoId: "h1", ...mudanca }));
  b.set(doc(db, EXT, "inspecoes/i1"), inspecao({
    datasAlteradas: { proximaRecarga: "2028-08-31" }, datasAnteriores: { proximaRecarga: "2027-08-31" }, ...insp,
  }));
  b.set(doc(db, EXT, "historico/h1"), historico({ origem: "inspecao" }));
  return b.commit();
}
/** Recarga m1 do EXT-001, com o histórico de mesmo id. */
function manter(db: Firestore, mudanca: Dados = {}, manut: Dados = {}, id = "m1") {
  const b = writeBatch(db);
  b.update(doc(db, EXT), { ...carimbo(db), ...RECARGA, ultimoHistoricoId: id, ...mudanca });
  b.set(doc(db, EXT, "historico", id), historico({ origem: "manutencao" }));
  b.set(doc(db, EXT, "manutencoes", id), manutencao(manut));
  return b.commit();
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
    const db = ctx.firestore() as unknown as Firestore;
    const b = writeBatch(db);
    b.set(doc(db, "users/admin"), { role: "admin" });
    b.set(doc(db, "users/tecnico"), { role: "tecnico" });
    b.set(doc(db, "users/estranho"), { role: "visitante" });
    b.set(doc(db, "users/semrole"), { nome: "x" });
    b.set(doc(db, "config/app"), { diasAviso: 30 });
    b.set(doc(db, "locais/l1"), { nome: "Local 1", tipo: "ponto" });
    b.set(doc(db, "locais/l2"), { nome: "Local 2", tipo: "ponto" });
    b.set(doc(db, EXT), extintor("EXT-001", { criadoEm: CRIADO, ultimoHistoricoId: "h0" }));
    b.set(doc(db, EXT, "historico/h0"), historico());
    b.set(doc(db, EXT, "inspecoes/i0"), inspecao());
    b.set(doc(db, EXT, "manutencoes/m0"), manutencao());
    await b.commit();
  });
});

const COLECOES = ["config", "locais", "extintores", `${EXT}/historico`, `${EXT}/inspecoes`, `${EXT}/manutencoes`];

test("admin e técnico leem tudo da equipe", async () => {
  for (const uid of ["admin", "tecnico"])
    for (const c of COLECOES) await assertSucceeds(getDocs(collection(como(uid), c)));
});

test("sem login, sem users, sem role ou com role desconhecido: não lê nem grava", async () => {
  for (const db of [anonimo(), como("ninguem"), como("semrole"), como("estranho")]) {
    for (const c of COLECOES) await assertFails(getDocs(collection(db, c)));
    await assertFails(setDoc(doc(db, "locais/novo"), { nome: "N", tipo: "ponto" }));
    await assertFails(setDoc(doc(db, "extintores/EXT-002"), extintor("EXT-002")));
    await assertFails(alterar(db));
    await assertFails(updateDoc(doc(db, EXT), { datasParaRevisar: false, atualizadoPor: "x" }));
    await assertFails(setDoc(doc(db, EXT, "manutencoes/m1"), manutencao()));
  }
  for (const uid of ["ninguem", "semrole", "estranho"]) await assertFails(inspecionar(como(uid), {}, { uid }));
});

test("users: cada um lê o próprio, admin lê e grava todos", async () => {
  await assertSucceeds(getDoc(doc(como("tecnico"), "users/tecnico")));
  await assertSucceeds(getDoc(doc(como("semrole"), "users/semrole")));
  await assertSucceeds(getDoc(doc(como("admin"), "users/tecnico")));
  await assertFails(getDoc(doc(como("tecnico"), "users/admin")));
  await assertFails(getDoc(doc(anonimo(), "users/tecnico")));

  await assertFails(updateDoc(doc(como("tecnico"), "users/tecnico"), { role: "admin" }));
  await assertFails(setDoc(doc(como("ninguem"), "users/ninguem"), { role: "tecnico" }));
  await assertFails(deleteDoc(doc(como("tecnico"), "users/estranho")));
  await assertSucceeds(updateDoc(doc(como("admin"), "users/tecnico"), { role: "admin" }));
  await assertSucceeds(setDoc(doc(como("admin"), "users/ninguem"), { role: "tecnico" }));
});

test("config: só admin grava", async () => {
  await assertFails(updateDoc(doc(como("tecnico"), "config/app"), { diasAviso: 60 }));
  await assertSucceeds(updateDoc(doc(como("admin"), "config/app"), { diasAviso: 60 }));
});

test("locais: equipe cria e altera", async () => {
  await assertSucceeds(setDoc(doc(como("tecnico"), "locais/l3"), { nome: "Local 3", tipo: "veiculo" }));
  await assertSucceeds(updateDoc(doc(como("tecnico"), "locais/l1"), { nome: "Outro" }));
});

test("apagar: só admin", async () => {
  for (const p of ["locais/l2", `${EXT}/inspecoes/i0`, `${EXT}/manutencoes/m0`, EXT]) {
    await assertFails(deleteDoc(doc(como("tecnico"), p)));
    await assertSucceeds(deleteDoc(doc(como("admin"), p)));
  }
});

test("histórico: ninguém altera nem apaga, nem o admin", async () => {
  for (const uid of ["tecnico", "admin"]) {
    const h0 = doc(como(uid), EXT, "historico/h0");
    await assertFails(updateDoc(h0, { alteradoPor: "Outra" }));
    await assertFails(setDoc(h0, historico()));
    await assertFails(deleteDoc(h0));
  }
});

test("extintor: cadastro válido", async () => {
  const db = como("tecnico");
  await assertSucceeds(setDoc(doc(db, "extintores/EXT-002"), extintor("EXT-002")));
  await assertSucceeds(setDoc(doc(db, "extintores/EXT-1000"), extintor("EXT-1000")));
  const semOpcionais = extintor("EXT-003");
  for (const c of ["situacaoInspecao", "proximaRecarga", "proximoTesteHidrostatico", "ultimoHistoricoId"]) delete semOpcionais[c];
  await assertSucceeds(setDoc(doc(db, "extintores/EXT-003"), semOpcionais));
});

test("extintor: código precisa ser o ID e ter o formato EXT-000", async () => {
  const db = como("tecnico");
  await assertFails(setDoc(doc(db, "extintores/EXT-002"), extintor("EXT-003")));
  for (const id of ["EXT-02", "ext-002", "EXT-002A", "XEXT-002", "002"])
    await assertFails(setDoc(doc(db, "extintores", id), extintor(id)));
});

const INVALIDOS: Dados[] = [
  { tipo: "invalido" }, { situacao: "outra" }, { situacaoInspecao: "problema" },
  { ultimaRecarga: "31/08/2027" }, { proximaRecarga: "2027-13-01" }, { proximaRecarga: CRIADO }, { proximaRecarga: "" },
  { ultimoTesteHidrostatico: "2027-08" }, { proximoTesteHidrostatico: "2027-08-32" },
  { localId: "inexistente" }, { localId: null },
];

test("extintor: valores inválidos são recusados no cadastro e na alteração com histórico", async () => {
  const db = como("tecnico");
  for (const extra of INVALIDOS) {
    await assertFails(setDoc(doc(db, "extintores/EXT-002"), extintor("EXT-002", extra)));
    await assertFails(alterar(db, extra));
  }
  await assertFails(setDoc(doc(db, "extintores/EXT-002"), extintor("EXT-002", { criadoEm: CRIADO })));
  await assertFails(setDoc(doc(db, "extintores/EXT-002"), extintor("EXT-002", { ultimoHistoricoId: "h1" })));
  for (const c of ["tipo", "situacao", "localId", "criadoEm"]) {
    const d = extintor("EXT-002");
    delete d[c];
    await assertFails(setDoc(doc(db, "extintores/EXT-002"), d));
  }
});

test("extintor: codigo e criadoEm não mudam nem com histórico", async () => {
  const db = como("tecnico");
  await assertFails(alterar(db, { codigo: "EXT-009" }));
  await assertFails(alterar(db, { criadoEm: serverTimestamp() }));
  await assertFails(alterar(db, { criadoEm: deleteField() }));
  await assertFails(alterar(como("admin"), { codigo: "EXT-009" }));
  await assertSucceeds(alterar(db));
});

test("extintor: setDoc não sobrescreve um cadastro existente", async () => {
  const db = como("tecnico");
  await assertFails(setDoc(doc(db, EXT), extintor("EXT-001")));
  await assertFails(setDoc(doc(db, EXT), extintor("EXT-001", { criadoEm: CRIADO, ultimoHistoricoId: "h0", tipo: "co2" })));
  await assertSucceeds(setDoc(doc(db, "extintores/EXT-002"), extintor("EXT-002")));
});

test("alteração de dados exige histórico novo no mesmo lote", async () => {
  for (const uid of ["tecnico", "admin"]) {
    const db = como(uid);
    const ref = doc(db, EXT);
    const c = carimbo(db);
    await assertFails(updateDoc(ref, { ...c, proximaRecarga: "2028-08-31" }));
    await assertFails(updateDoc(ref, { ...c, proximaRecarga: "2028-08-31", ultimoHistoricoId: "h1" }));
    await assertFails(updateDoc(ref, { ...c, localId: "l2" }));
    await assertFails(updateDoc(ref, { ...c, campoNovo: 1 }));
  }
  await assertSucceeds(alterar(como("tecnico")));
  await assertSucceeds(alterar(como("tecnico"), { localId: "l2" }, {}, "h2"));
  await assertSucceeds(alterar(como("admin"), { situacao: "fora_de_uso" }, {}, "h3"));
});

test("histórico antigo não serve para uma nova alteração", async () => {
  const db = como("tecnico");
  await assertFails(alterar(db, {}, {}, "h0"));
  await assertFails(updateDoc(doc(db, EXT), { ...carimbo(db), proximaRecarga: "2028-08-31", ultimoHistoricoId: "h0" }));
  await assertSucceeds(alterar(db));
  // Voltar o ponteiro para um item antigo também não vale.
  await assertFails(updateDoc(doc(db, EXT), { ...carimbo(db), proximaRecarga: "2029-08-31", ultimoHistoricoId: "h0" }));
});

test("histórico só nasce junto com a alteração do extintor", async () => {
  const db = como("tecnico");
  await assertFails(setDoc(doc(db, EXT, "historico/h1"), historico()));

  // Lote que altera o extintor, mas aponta para outro item.
  const dois = writeBatch(db);
  dois.update(doc(db, EXT), { ...carimbo(db), proximaRecarga: "2028-08-31", ultimoHistoricoId: "h1" });
  dois.set(doc(db, EXT, "historico/h1"), historico());
  dois.set(doc(db, EXT, "historico/h2"), historico());
  await assertFails(dois.commit());

  // Extintor que já aponta para um item que não existe.
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(EXT).update({ ultimoHistoricoId: "h9" }));
  await assertFails(setDoc(doc(db, EXT, "historico/h9"), historico()));

  // Extintor inexistente ou criado no mesmo lote.
  await assertFails(setDoc(doc(db, "extintores/EXT-002/historico/h1"), historico()));
  const novo = writeBatch(db);
  novo.set(doc(db, "extintores/EXT-002"), extintor("EXT-002", { ultimoHistoricoId: "h1" }));
  novo.set(doc(db, "extintores/EXT-002/historico/h1"), historico());
  await assertFails(novo.commit());

  await assertSucceeds(alterar(db));
});

test("histórico: conteúdo obrigatório", async () => {
  const db = como("tecnico");
  for (const extra of [
    { alteradoPor: "" }, { alteradoPor: null }, { origem: "importacao" },
    { alteracoes: [] }, { alteracoes: "texto" }, { data: CRIADO },
  ]) await assertFails(alterar(db, {}, extra));
  let n = 1;
  for (const origem of ["inspecao", "edicao"]) await assertSucceeds(alterar(db, {}, { origem }, `h${n++}`));
});

test("inspeção sem mudança de dados: extintor e inspeção nova no mesmo lote", async () => {
  const db = como("tecnico");
  // O extintor do beforeEach não tem ultimaInspecaoId, como os já cadastrados.
  await assertFails(updateDoc(doc(db, EXT), camposInspecao()));
  await assertFails(updateDoc(doc(db, EXT), { situacaoInspecao: "ok" }));
  await assertFails(setDoc(doc(db, EXT, "inspecoes/i1"), inspecao()));
  // i0 já existe: não pode ser reaproveitada, nem só apontada.
  await assertFails(updateDoc(doc(db, EXT), camposInspecao({ ultimaInspecaoId: "i0" })));
  await assertFails(inspecionar(db, {}, {}, "i0"));
  for (const extra of [
    { ultimaInspecaoId: "i2" }, { ultimaInspecaoId: null }, { situacaoInspecao: "atencao" }, { ultimaInspecao: CRIADO },
    { proximaRecarga: "2028-08-31" }, { proximoTesteHidrostatico: "2028-08-31" }, { localId: "l2" },
    { tipo: "co2" }, { situacao: "fora_de_uso" }, { datasParaRevisar: true }, { ultimoHistoricoId: "h1" },
  ]) await assertFails(inspecionar(db, extra));
  await assertSucceeds(inspecionar(db));
  // Já apontada: não dá para gravar por cima. Uma segunda inspeção, com outro id, vale.
  await assertFails(inspecionar(db));
  await assertSucceeds(inspecionar(db, {}, {}, "i2"));
  await assertFails(updateDoc(doc(db, EXT), camposInspecao({ ultimaInspecaoId: "i1" })));
});

test("uma inspeção a mais no mesmo lote é recusada", async () => {
  const db = como("tecnico");
  const b = writeBatch(db);
  b.update(doc(db, EXT), camposInspecao());
  b.set(doc(db, EXT, "inspecoes/i1"), inspecao());
  b.set(doc(db, EXT, "inspecoes/i2"), inspecao());
  await assertFails(b.commit());
});

test("inspeção: conteúdo obrigatório", async () => {
  const db = como("tecnico");
  const semLacre = checklist();
  delete semLacre.lacre;
  for (const extra of [
    { uid: "admin" }, { inspecionadoPor: "" }, { inspecionadoPor: null }, { data: CRIADO },
    { checklist: null }, { checklist: {} }, { checklist: semLacre }, { checklist: checklist({ extra: "ok" }) },
    { checklist: { ...semLacre, outro: "ok" } }, { checklist: checklist({ lacre: "sim" }) }, { checklist: checklist({ lacre: null }) },
    { checklist: checklist({ lacre: "problema" }) }, { resultado: "atencao" }, { resultado: "problema" }, { observacao: 1 },
    { fotoExtintor: "fotos/EXT-001/i1/extintor.jpg" }, { fotoEtiqueta: null },
    { datasAlteradas: { proximaRecarga: "2028-08-31" } }, { datasAnteriores: { proximaRecarga: "2028-08-31" } },
  ]) await assertFails(inspecionar(db, {}, extra));
  // Resultado errado dos dois lados também não passa.
  await assertFails(inspecionar(db, { situacaoInspecao: "atencao" }, { resultado: "atencao" }));
  await assertFails(inspecionar(db, {}, { checklist: checklist({ lacre: "problema" }) }));
  await assertSucceeds(inspecionar(db, { situacaoInspecao: "atencao" },
    { resultado: "atencao", observacao: "Lacre rompido", checklist: checklist({ lacre: "problema" }) }));
});

test("inspeção em extintor fora de uso é recusada", async () => {
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(EXT).update({ situacao: "fora_de_uso" }));
  await assertFails(inspecionar(como("tecnico")));
});

test("inspeção que muda uma data: extintor, inspeção e histórico no mesmo lote", async () => {
  const db = como("tecnico");
  await assertFails(inspecionarComDatas(db, { datasParaRevisar: false }));
  await assertFails(inspecionarComDatas(db, {}, { datasAlteradas: null }));
  await assertFails(inspecionarComDatas(db, {}, { datasAnteriores: null }));
  await assertFails(inspecionarComDatas(db, { ultimaInspecao: CRIADO }));
  await assertSucceeds(inspecionarComDatas(db));
});

test("campos da inspeção não mudam só com histórico, nem no cadastro", async () => {
  for (const uid of ["tecnico", "admin"])
    for (const extra of [{ situacaoInspecao: "ok" }, { ultimaInspecao: serverTimestamp() }, { ultimaInspecaoId: "i0" }, camposInspecao()])
      await assertFails(alterar(como(uid), extra));
  for (const extra of [{ ultimaInspecao: CRIADO }, { ultimaInspecaoId: "i1" }])
    await assertFails(setDoc(doc(como("tecnico"), "extintores/EXT-002"), extintor("EXT-002", extra)));
});

test("marcar como revisado: só desliga datasParaRevisar", async () => {
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(EXT).update({ datasParaRevisar: true }));
  const db = como("tecnico");
  const ref = doc(db, EXT);
  const c = carimbo(db);
  await assertFails(updateDoc(ref, { ...c, datasParaRevisar: false, proximaRecarga: "2028-08-31" }));
  await assertFails(updateDoc(ref, { ...c, datasParaRevisar: false, situacaoInspecao: "ok" }));
  await assertFails(updateDoc(ref, { ...c, datasParaRevisar: false, atualizadoPor: "admin" }));
  await assertFails(updateDoc(ref, { ...c, datasParaRevisar: false, atualizadoEm: CRIADO }));
  await assertSucceeds(updateDoc(ref, { ...c, datasParaRevisar: false }));
  await assertFails(updateDoc(ref, { ...c, datasParaRevisar: true }));
});

test("inspecoes: ninguém altera, nem o admin; só o admin apaga", async () => {
  await assertSucceeds(inspecionar(como("tecnico")));
  for (const uid of ["tecnico", "admin"]) await assertFails(updateDoc(doc(como(uid), EXT, "inspecoes/i1"), { observacao: "x" }));
  await assertFails(deleteDoc(doc(como("tecnico"), EXT, "inspecoes/i1")));
  await assertSucceeds(deleteDoc(doc(como("admin"), EXT, "inspecoes/i1")));
});

test("manutenção de recarga: datas do extintor, histórico e manutenção no mesmo lote", async () => {
  const db = como("tecnico");
  // Manutenção sem mudar as datas da ficha.
  await assertFails(setDoc(doc(db, EXT, "manutencoes/m1"), manutencao()));
  // Datas diferentes das da manutenção, ou algo a mais.
  for (const extra of [
    { proximaRecarga: "2029-08-31" }, { ultimaRecarga: "2026-08-02" }, { ultimaRecarga: null },
    { proximoTesteHidrostatico: "2030-01-31" }, { localId: "l2" }, { tipo: "co2" }, { datasParaRevisar: true },
    { situacao: "fora_de_uso" }, { situacao: "em_manutencao" }, { situacaoInspecao: "ok" },
  ]) await assertFails(manter(db, extra));
  // Sem histórico, ou com histórico de outro id.
  const sem = writeBatch(db);
  sem.update(doc(db, EXT), { ...carimbo(db), ...RECARGA });
  sem.set(doc(db, EXT, "manutencoes/m1"), manutencao());
  await assertFails(sem.commit());
  const outro = writeBatch(db);
  outro.update(doc(db, EXT), { ...carimbo(db), ...RECARGA, ultimoHistoricoId: "h1" });
  outro.set(doc(db, EXT, "historico/h1"), historico());
  outro.set(doc(db, EXT, "manutencoes/m1"), manutencao());
  await assertFails(outro.commit());
  await assertSucceeds(manter(db));
  // As datas já conferem: um segundo registro igual não precisa de histórico.
  await assertSucceeds(setDoc(doc(db, EXT, "manutencoes/m2"), manutencao()));
});

test("manutenção: conteúdo obrigatório", async () => {
  const db = como("tecnico");
  for (const extra of [
    { uid: "admin" }, { registradoPor: "" }, { registradoPor: null }, { data: CRIADO }, { tipo: "outro" }, { tipo: "nivel1" },
    { tipo: "nivel3_teste_hidrostatico" }, { tipo: "substituicao" }, { extra: 1 }, { empresa: 1 }, { numeroOS: 1 }, { observacao: [] },
    { dataServico: null }, { dataServico: "01/08/2026" }, { proximaData: null }, { proximaData: "2028-08-30" },
    { proximaRecarga: "2028-08-31" }, { novoCodigo: "EXT-001" },
  ]) await assertFails(manter(db, {}, extra));
  // Coerentes com a ficha, mas impossíveis: futura, dia inexistente e próxima antes do serviço.
  for (const [ultimaRecarga, proximaRecarga] of [["2090-01-01", "2091-01-01"], ["2026-02-30", "2028-08-31"], ["2026-08-01", "2026-08-01"], ["2026-08-01", "2025-08-01"]])
    await assertFails(manter(db, { ultimaRecarga, proximaRecarga }, { dataServico: ultimaRecarga, proximaData: proximaRecarga }));
  await assertSucceeds(manter(db, {}, { empresa: "Empresa X", numeroOS: "1", observacao: "ok" }));
});

test("teste hidrostático com e sem recarga, e nível 1", async () => {
  const db = como("tecnico");
  const teste = { ultimoTesteHidrostatico: "2026-08-01", proximoTesteHidrostatico: "2031-08-31" };
  const m = { tipo: "nivel3_teste_hidrostatico", proximaData: "2031-08-31" };
  // Datas da recarga mudando sem constar na manutenção, e o contrário.
  await assertFails(manter(db, teste, m));
  await assertFails(manter(db, { ...teste, ultimaRecarga: deleteField(), proximaRecarga: "2027-08-31" }, { ...m, proximaRecarga: "2028-08-31" }));
  await assertSucceeds(manter(db, { ...teste, ultimaRecarga: deleteField(), proximaRecarga: "2027-08-31" }, m));
  await assertSucceeds(manter(db, teste, { ...m, proximaRecarga: "2028-08-31" }, "m2"));

  const nivel1 = manutencao({ tipo: "nivel1", proximaData: null });
  await assertFails(setDoc(doc(db, EXT, "manutencoes/m3"), { ...nivel1, proximaData: "2028-08-31" }));
  await assertSucceeds(setDoc(doc(db, EXT, "manutencoes/m3"), nivel1));
  await assertFails(manter(db, { proximaRecarga: "2029-08-31" }, nivel1, "m4"));
});

test("manutenção: sem role ou sem login, extintor inexistente ou fora de uso", async () => {
  for (const uid of ["ninguem", "semrole", "estranho"]) await assertFails(manter(como(uid), {}, { uid }));
  await assertFails(manter(anonimo()));
  const nivel1 = manutencao({ tipo: "nivel1", proximaData: null });
  await assertFails(setDoc(doc(como("tecnico"), "extintores/EXT-404/manutencoes/m1"), nivel1));
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(EXT).update({ situacao: "fora_de_uso" }));
  await assertFails(setDoc(doc(como("tecnico"), EXT, "manutencoes/m1"), nivel1));
  await assertFails(manter(como("tecnico"), { situacao: "ativo" }));
});

test("manutenção: ninguém altera, nem o admin", async () => {
  await assertSucceeds(manter(como("tecnico")));
  for (const uid of ["tecnico", "admin"]) {
    await assertFails(updateDoc(doc(como(uid), EXT, "manutencoes/m1"), { observacao: "x" }));
    await assertFails(setDoc(doc(como(uid), EXT, "manutencoes/m1"), manutencao({ uid })));
  }
});

test("histórico de origem manutenção exige a manutenção nova no mesmo lote", async () => {
  const db = como("tecnico");
  await assertFails(alterar(db, {}, { origem: "manutencao" }));
  // m0 já existe: não serve para uma nova alteração.
  await assertFails(alterar(db, {}, { origem: "manutencao" }, "m0"));
  await assertSucceeds(alterar(db));
});

/** Substitui o EXT-001 pelo EXT-002 em um lote. */
function substituir(db: Firestore, antigo: Dados = {}, novo: Dados | null = {}, manut: Dados = {}) {
  const b = writeBatch(db);
  if (novo) b.set(doc(db, "extintores/EXT-002"), extintor("EXT-002", { ...carimbo(db), ...novo }));
  b.update(doc(db, EXT), { ...carimbo(db), situacao: "fora_de_uso", ultimoHistoricoId: "m1", ...antigo });
  b.set(doc(db, EXT, "historico/m1"), historico({ origem: "manutencao" }));
  b.set(doc(db, EXT, "manutencoes/m1"), manutencao({ tipo: "substituicao", proximaData: null, novoCodigo: "EXT-002", ...manut }));
  return b.commit();
}

test("substituir: o novo nasce no lote, no local do antigo, e o antigo sai", async () => {
  const db = como("tecnico");
  await assertFails(substituir(db, {}, null));
  await assertFails(substituir(db, {}, { localId: "l2" }));
  await assertFails(substituir(db, { situacao: "ativo" }));
  await assertFails(substituir(db, { situacao: "em_manutencao", localId: "l2" }));
  await assertFails(substituir(db, { proximaRecarga: "2028-08-31" }));
  for (const m of [{ novoCodigo: null }, { novoCodigo: "EXT-001" }, { novoCodigo: "EXT-404" }, { proximaData: "2028-08-31" }, { uid: "admin" }])
    await assertFails(substituir(db, {}, {}, m));
  // O lote com mais consultas às regras: o antigo também troca de local.
  await assertSucceeds(substituir(db, { situacao: "ativo", localId: "l2" }));
});

test("substituir por um extintor que já existia é recusado", async () => {
  const db = como("tecnico");
  await assertSucceeds(setDoc(doc(db, "extintores/EXT-002"), extintor("EXT-002")));
  await assertFails(substituir(db, {}, null));
  await assertFails(substituir(db));
});

/** Lote de importação com n extintores, cada um em um local diferente. */
async function importar(n: number, locaisNoLote: boolean) {
  const db = como("tecnico");
  const b = writeBatch(db);
  for (let i = 0; i < n; i++) {
    const local = doc(db, "locais", `imp${i}`);
    if (locaisNoLote) b.set(local, { nome: `Local ${i}`, tipo: "ponto" });
    else await setDoc(local, { nome: `Local ${i}`, tipo: "ponto" });
    const codigo = `EXT-${100 + i}`;
    b.set(doc(db, "extintores", codigo), extintor(codigo, { localId: `imp${i}` }));
  }
  return b.commit();
}

test("importação: 10 extintores por lote, em locais diferentes", async () => {
  await assertSucceeds(importar(10, false));
});

test("importação: 10 extintores com os 10 locais no mesmo lote", async () => {
  await assertSucceeds(importar(10, true));
});

// O limite é de 20 consultas por lote: 1 do role e 1 por local. O emulador reaproveita a do role.
test("importação: teto no emulador é de 19 extintores com locais já gravados", async () => {
  await assertSucceeds(importar(19, false));
  await env.clearFirestore();
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc("users/tecnico").set({ role: "tecnico" }));
  await assertFails(importar(20, false));
});

test("aceita todos os tipos e situações do plano", async () => {
  const db = como("tecnico");
  let n = 500;
  for (const tipo of ["agua", "espuma", "pqs_bc", "pqs_abc", "co2", "classe_d", "classe_k", "outro"]) {
    const codigo = `EXT-${n++}`;
    await assertSucceeds(setDoc(doc(db, "extintores", codigo), extintor(codigo, { tipo })));
  }
  for (const situacao of ["ativo", "em_manutencao", "fora_de_uso"]) {
    const codigo = `EXT-${n++}`;
    await assertSucceeds(setDoc(doc(db, "extintores", codigo), extintor(codigo, { situacao })));
  }
});

const LONGO = "a".repeat(2001);
const NOME_LONGO = "a".repeat(201);

test("locais: só os campos conhecidos, com tipos e tamanhos", async () => {
  const db = como("tecnico");
  const ok = { nome: "a".repeat(200), tipo: "ponto", unidade: "a".repeat(2000), setor: null };
  await assertSucceeds(setDoc(doc(db, "locais/l3"), ok));
  for (const extra of [
    { extra: 1 }, { nome: "" }, { nome: NOME_LONGO }, { nome: 1 }, { tipo: "outro" }, { tipo: null },
    { unidade: LONGO }, { setor: 1 }, { observacao: LONGO },
  ]) {
    await assertFails(setDoc(doc(db, "locais/l4"), { ...ok, ...extra }));
    await assertFails(updateDoc(doc(db, "locais/l1"), extra));
  }
});

test("extintor: textos, números, código e carimbo de quem gravou", async () => {
  const db = como("tecnico");
  const textos = ["localDescricao", "capacidadeExtintora", "unidade", "patrimonio", "fabricante", "numeroCilindro", "seloInmetro"];
  for (const extra of [
    ...textos.flatMap((c) => [{ [c]: LONGO }, { [c]: 1 }]),
    { carga: "4" }, { anoFabricacao: "2020" }, { localId: "" }, { atualizadoPor: "admin" }, { atualizadoEm: CRIADO },
  ] as Dados[]) {
    await assertFails(setDoc(doc(db, "extintores/EXT-002"), extintor("EXT-002", extra)));
    await assertFails(alterar(db, extra));
  }
  await assertFails(setDoc(doc(db, "extintores/EXT-1000000"), extintor("EXT-1000000")));
  const cheio = Object.fromEntries(textos.map((c) => [c, "a".repeat(2000)]));
  await assertSucceeds(setDoc(doc(db, "extintores/EXT-999999"), extintor("EXT-999999", { ...cheio, carga: 4.5, anoFabricacao: 2020 })));
  await assertSucceeds(alterar(db, { ...cheio, carga: 4.5, anoFabricacao: 2020 }));
});

test("inspeção com datas não muda o resto do extintor nem reativa um fora de uso", async () => {
  const db = como("tecnico");
  for (const extra of [{ tipo: "co2" }, { localId: "l2" }, { situacao: "em_manutencao" }, { situacao: "fora_de_uso" }, { patrimonio: "1" }])
    await assertFails(inspecionarComDatas(db, extra));
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(EXT).update({ situacao: "fora_de_uso" }));
  await assertFails(inspecionarComDatas(db));
  await assertFails(inspecionarComDatas(db, { situacao: "ativo" }));
});

test("inspeção e manutenção: limites de texto e chaves das datas", async () => {
  const db = como("tecnico");
  for (const extra of [
    { datasAlteradas: { proximaRecarga: "2028-08-31", tipo: "co2" } }, { datasAnteriores: { outra: null } },
    { datasAlteradas: { proximaRecarga: LONGO } },
  ]) await assertFails(inspecionarComDatas(db, {}, extra));
  for (const extra of [{ inspecionadoPor: NOME_LONGO }, { observacao: LONGO }]) await assertFails(inspecionar(db, {}, extra));
  for (const extra of [{ registradoPor: NOME_LONGO }, { empresa: LONGO }, { numeroOS: LONGO }, { observacao: LONGO }])
    await assertFails(manter(db, {}, extra));
  await assertSucceeds(inspecionarComDatas(db, {}, { inspecionadoPor: "a".repeat(200), observacao: "a".repeat(2000) }));
});

test("histórico: chaves conhecidas, limites e uid opcional igual ao do login", async () => {
  const db = como("tecnico");
  const item = { campo: "patrimonio", valorAntigo: null, valorNovo: "1" };
  for (const extra of [
    { extra: 1 }, { uid: "admin" }, { uid: null }, { alteradoPor: NOME_LONGO }, { alteracoes: Array(31).fill(item) },
  ]) await assertFails(alterar(db, {}, extra));
  await assertSucceeds(alterar(db, {}, { uid: "tecnico", alteracoes: Array(30).fill(item) }));
  await assertSucceeds(alterar(db, {}, {}, "h2"));
});
