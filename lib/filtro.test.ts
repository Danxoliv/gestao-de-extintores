import assert from "node:assert/strict";
import { test } from "node:test";
import { Timestamp } from "firebase/firestore";
import { agruparPorLocal, consultaDe, filtrar, lerFiltro, lerOrdem, ordenar, proximosPendentes } from "./filtro.ts";
import type { Extintor, Local } from "./tipos.ts";

const HOJE = "2026-03-10";
const local = (id: string, unidade: string | null, tipo: Local["tipo"] = "ponto") => ({ id, nome: `Nome ${id}`, tipo, unidade });
const LOCAIS = [local("a", "Norte"), local("b", "Norte"), local("c", "Sul"), local("d", null), local("e", null), local("v", "Sul", "veiculo")];
const ext = (id: string, localId: string, proximaRecarga: string | null = null, extra: Partial<Extintor> = {}) =>
  ({ id, codigo: id, localId, proximaRecarga, tipo: "co2", situacao: "ativo", criadoEm: null, ...extra }) as Extintor & { id: string };
const feita = { ultimaInspecao: Timestamp.fromDate(new Date("2026-03-05T12:00:00Z")) };

const ids = (l: { id: string }[]) => l.map((x) => x.id);
const f = (texto: string) => lerFiltro(new URLSearchParams(texto));

test("endereço: ida e volta, só com os filtros conhecidos", () => {
  const filtro = { contador: "vencido", unidade: "A & B/ç", local: "", tipo: "co2", busca: " x?y=1#z", ordem: "" };
  assert.deepEqual(f(consultaDe(filtro)), filtro);
  assert.equal(consultaDe(f("")), "");
  assert.equal(consultaDe(f("voltar=//outro.site&unidade=//outro.site")), "?unidade=%2F%2Foutro.site");
});

test("valor inválido vale como todos", () => {
  const lista = [ext("EXT-001", "a"), ext("EXT-002", "c", null, { tipo: "agua" })];
  const r = filtrar(f("contador=toString&unidade=Leste&local=zz&tipo=classe_k"), lista, LOCAIS, HOJE, 30);
  assert.deepEqual([r.contador, r.unidade, r.local, r.tipo, r.ativo], [null, "", "", "", false]);
  assert.deepEqual(ids(r.lista), ["EXT-001", "EXT-002"]);
  // Local de outra unidade não combina com a unidade escolhida.
  assert.equal(filtrar(f("unidade=Norte&local=c"), lista, LOCAIS, HOJE, 30).local, "");
});

test("filtros somados", () => {
  const lista = [
    ext("EXT-001", "a", "2026-01-31"), ext("EXT-002", "b", "2026-02-28"), ext("EXT-003", "b", "2030-01-31"),
    ext("EXT-004", "c", "2026-01-31"), ext("EXT-005", "a", "2026-01-31", { tipo: "agua" }),
  ];
  assert.deepEqual(ids(filtrar(f("contador=vencido&unidade=Norte&tipo=co2"), lista, LOCAIS, HOJE, 30).lista), ["EXT-001", "EXT-002"]);
  assert.deepEqual(ids(filtrar(f("unidade=Norte&busca=nome b"), lista, LOCAIS, HOJE, 30).lista), ["EXT-002", "EXT-003"]);
  assert.deepEqual(ids(filtrar(f("contador=veiculos"), lista, LOCAIS, HOJE, 30).veiculos), ["v"]);
});

test("grupos por unidade e local; sem unidade e excluído em grupos próprios, no fim", () => {
  const ponto = (id: string, nome: string, setor: string) => ({ ...local(id, "Norte"), nome, setor });
  const locais = [...LOCAIS, ponto("p10", "Ponto 10", "Doca"), ponto("p2", "Ponto 2", "Pátio"), ponto("p2b", "Ponto 2", "Doca")];
  const lista = [
    ext("EXT-001", "sumiu1"), ext("EXT-002", "d"), ext("EXT-003", "p10"), ext("EXT-004", "c"), ext("EXT-005", "a"),
    ext("EXT-006", "p2"), ext("EXT-007", "sumiu2"), ext("EXT-008", "a"),
  ];
  assert.deepEqual(agruparPorLocal(lista, locais).map((g) => [g.titulo, ...ids(g.itens)]), [
    ["Norte · Nome a", "EXT-005", "EXT-008"],
    ["Norte · Ponto 2 · Pátio", "EXT-006"],
    ["Norte · Ponto 10", "EXT-003"],
    ["Sul · Nome c", "EXT-004"],
    ["Sem unidade · Nome d", "EXT-002"],
    ["Local excluído", "EXT-001", "EXT-007"],
  ]);
});

test("próximo pendente segue a lista agrupada, um local por vez", () => {
  const locais = [...LOCAIS, local("f", "Norte")];
  const lista = [
    ext("EXT-002", "f", "2020-01-31"), ext("EXT-003", "b", "2030-01-31"), ext("EXT-004", "b", "2031-01-31"),
    ext("EXT-005", "c", "2019-01-31"), ext("EXT-006", "d", "2018-01-31"), ext("EXT-007", "f", "2032-01-31"),
  ];
  assert.deepEqual(ids(proximosPendentes(lista, ext("EXT-001", "a"), locais, HOJE)),
    ["EXT-003", "EXT-004", "EXT-002", "EXT-007", "EXT-005", "EXT-006"]);
});

test("ordem da tabela: código numérico, sem data no fim nos dois sentidos", () => {
  const lista = [ext("EXT-9", "c", "2030-01-31"), ext("EXT-10", "a", "2020-01-31"), ext("EXT-11", "b")];
  const por = (ordem: string) => ids(ordenar(lista, ordem, LOCAIS, HOJE, 30));
  assert.deepEqual(por("codigo"), ["EXT-9", "EXT-10", "EXT-11"]);
  assert.deepEqual(por("-codigo"), ["EXT-11", "EXT-10", "EXT-9"]);
  assert.deepEqual(por("data"), ["EXT-10", "EXT-9", "EXT-11"]);
  assert.deepEqual(por("-data"), ["EXT-9", "EXT-10", "EXT-11"]);
  assert.deepEqual(por("local"), ["EXT-10", "EXT-11", "EXT-9"]);
  assert.deepEqual(por("situacao"), ["EXT-10", "EXT-11", "EXT-9"]);
  assert.deepEqual(lerOrdem("-toString"), { coluna: "data", desc: false });
  assert.equal(consultaDe(f("ordem=-codigo")), "?ordem=-codigo");
});

test("próximo pendente: local, unidade, resto; em cada local, por vencimento", () => {
  const atual = ext("EXT-001", "a");
  const lista = [
    ext("EXT-002", "c", "2020-01-31"), ext("EXT-003", "b", "2027-01-31"), ext("EXT-004", "b", "2026-01-31"),
    ext("EXT-005", "a"), ext("EXT-006", "a", "2030-01-31"), atual,
    ext("EXT-007", "a", "2020-01-31", feita), ext("EXT-008", "a", "2020-01-31", { situacao: "fora_de_uso" }),
  ];
  assert.deepEqual(ids(proximosPendentes(lista, atual, LOCAIS, HOJE)), ["EXT-006", "EXT-005", "EXT-004", "EXT-003", "EXT-002"]);
  assert.deepEqual(proximosPendentes([atual], atual, LOCAIS, HOJE), []);
  // Sem unidade não é "a mesma unidade".
  assert.deepEqual(ids(proximosPendentes([ext("EXT-002", "c", "2026-01-31"), ext("EXT-003", "e")], ext("EXT-001", "d"), LOCAIS, HOJE)), ["EXT-002", "EXT-003"]);
});
