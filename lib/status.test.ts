import assert from "node:assert/strict";
import { test } from "node:test";
import { Timestamp } from "firebase/firestore";
import { dataLocal } from "./previa.ts";
import {
  doContador, inspecaoPendente, porVencimento, somarDias, statusDe, testeSemData, vencimento, veiculosSemExtintor, type Contador,
} from "./status.ts";

const HOJE = "2026-03-10";
const ext = (proximaRecarga: string | null, proximoTesteHidrostatico: string | null = null) =>
  ({ proximaRecarga, proximoTesteHidrostatico });
const status = (r: string | null, t: string | null = null) => statusDe(ext(r, t), HOJE, 30);

test("limites: ontem, hoje, 30 e 31 dias", () => {
  assert.equal(status("2026-03-09"), "vencido");
  assert.equal(status("2026-03-10"), "vence_em_breve");
  assert.equal(status("2026-04-09"), "vence_em_breve");
  assert.equal(status("2026-04-10"), "em_dia");
  assert.equal(statusDe(ext(HOJE), HOJE, 0), "vence_em_breve");
});

test("sem data e as duas datas", () => {
  assert.equal(status(null), "sem_data");
  assert.equal(status(null, "2030-01-31"), "sem_data");
  assert.equal(status(null, "2026-03-09"), "vencido");
  assert.equal(status(null, "2026-03-20"), "vence_em_breve");
  assert.equal(status("2030-01-31", "2026-03-09"), "vencido");
  assert.equal(status("2026-03-20", "2030-01-31"), "vence_em_breve");
  assert.deepEqual(vencimento(ext("2030-01-31", "2029-01-31")), { data: "2029-01-31", hidrostatico: true });
  assert.deepEqual(vencimento(ext("2030-01-31", "2030-01-31")), { data: "2030-01-31", hidrostatico: false });
  assert.deepEqual(vencimento(ext(null)), { data: null, hidrostatico: false });
});

test("soma de dias atravessa mês, ano e bissexto", () => {
  assert.equal(somarDias("2026-01-31", 1), "2026-02-01");
  assert.equal(somarDias("2026-12-15", 30), "2027-01-14");
  assert.equal(somarDias("2028-02-28", 1), "2028-02-29");
  assert.equal(somarDias("2027-02-28", 1), "2027-03-01");
  assert.equal(statusDe(ext("2028-03-01"), "2028-01-31", 30), "vence_em_breve");
});

const em = (iso: string) => Timestamp.fromDate(new Date(iso));
const item = (id: string, localId: string, r: string | null, extra: object = {}) => ({
  id, localId, ...ext(r), situacao: "ativo" as "ativo" | "em_manutencao" | "fora_de_uso",
  situacaoInspecao: null as "ok" | "atencao" | null, datasParaRevisar: false, ...extra,
});

const lista = [
  item("EXT-001", "v1", "2026-01-31", { situacaoInspecao: "atencao" }),
  item("EXT-002", "v1", "2026-03-31", { situacao: "em_manutencao" }),
  item("EXT-003", "p1", null, { datasParaRevisar: true, ultimaInspecao: em("2026-03-05T12:00:00Z") }),
  item("EXT-004", "p1", "2027-01-31", { ultimaInspecao: em("2026-02-15T12:00:00Z") }),
  item("EXT-005", "v2", "2020-01-31", { situacao: "fora_de_uso", situacaoInspecao: "atencao", datasParaRevisar: true }),
];

test("cada contador bate com a lista; fora de uso não conta", () => {
  const esperado: Record<Contador, string[]> = {
    vencido: ["EXT-001"],
    vence_em_breve: ["EXT-002"],
    sem_data: ["EXT-003"],
    em_dia: ["EXT-004"],
    atencao: ["EXT-001"],
    datas_alteradas: ["EXT-003"],
    inspecao_pendente: ["EXT-001", "EXT-002", "EXT-004"],
  };
  for (const [c, ids] of Object.entries(esperado))
    assert.deepEqual(doContador(lista, c as Contador, HOJE, 30).map((x) => x.id), ids, c);
});

test("veículo só com extintor fora de uso está sem extintor", () => {
  const local = (id: string, tipo: "ponto" | "veiculo") => ({ id, tipo });
  const locais = [local("v1", "veiculo"), local("v2", "veiculo"), local("v3", "veiculo"), local("p2", "ponto")];
  assert.deepEqual(veiculosSemExtintor(locais, lista).map((l) => l.id), ["v2", "v3"]);
});

test("ordem: vencimento, sem data no fim, código", () => {
  const itens = [item("EXT-10", "p", null), item("EXT-9", "p", null), item("EXT-2", "p", "2027-01-31"), item("EXT-3", "p", "2026-01-31")];
  assert.deepEqual(itens.sort(porVencimento).map((x) => x.id), ["EXT-3", "EXT-2", "EXT-9", "EXT-10"]);
});

test("teste hidrostático sem data: fora de uso não avisa", () => {
  assert.equal(testeSemData({ situacao: "ativo" }), true);
  assert.equal(testeSemData({ situacao: "em_manutencao", proximoTesteHidrostatico: null }), true);
  assert.equal(testeSemData({ situacao: "ativo", proximoTesteHidrostatico: "2030-01-31" }), false);
  assert.equal(testeSemData({ situacao: "fora_de_uso" }), false);
});

test("virada do dia no fuso do Brasil", () => {
  process.env.TZ = "America/Sao_Paulo";
  const antes = dataLocal(new Date("2026-03-11T02:59:00Z"));
  const depois = dataLocal(new Date("2026-03-11T03:00:00Z"));
  assert.deepEqual([antes, depois], ["2026-03-10", "2026-03-11"]);
  assert.equal(statusDe(ext("2026-03-10"), antes, 30), "vence_em_breve");
  assert.equal(statusDe(ext("2026-03-10"), depois, 30), "vencido");
});

test("inspeção pendente: virada do mês no fuso do Brasil", () => {
  process.env.TZ = "America/Sao_Paulo";
  const pendente = (ultima: string | null, agora: string, situacao: "ativo" | "em_manutencao" | "fora_de_uso" = "ativo") =>
    inspecaoPendente({ situacao, ultimaInspecao: ultima ? em(ultima) : null }, new Date(agora));
  // 03:00Z do dia 1º é meia-noite no Brasil.
  assert.equal(pendente("2026-03-01T03:00:00Z", "2026-04-01T02:59:00Z"), false);
  assert.equal(pendente("2026-03-01T03:00:00Z", "2026-04-01T03:00:00Z"), true);
  assert.equal(pendente("2026-04-01T02:59:00Z", "2026-04-01T03:00:00Z"), true);
  assert.equal(pendente("2026-04-01T03:00:00Z", "2026-04-01T03:00:00Z"), false);
  assert.equal(pendente("2025-12-10T12:00:00Z", "2026-12-10T12:00:00Z"), true);
  assert.equal(pendente(null, "2026-12-10T12:00:00Z"), true);
  assert.equal(pendente(null, "2026-12-10T12:00:00Z", "em_manutencao"), true);
  assert.equal(pendente(null, "2026-12-10T12:00:00Z", "fora_de_uso"), false);
});
