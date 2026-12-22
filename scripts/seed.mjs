// Dados fictícios para o emulador local. Apaga o que houver no Firestore do emulador e grava de novo.
// Os endereços são fixos: não há como apontar para um projeto real.
import assert from "node:assert/strict";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { dataLocal } from "../lib/previa.ts";
import { somarDias } from "../lib/status.ts";

const PROJETO = "demo-extintores";
const AUTH = "http://127.0.0.1:9099";
const SENHA = "teste-emulador";

// Endereço que só o emulador tem.
const emulador = await fetch(`${AUTH}/emulator/v1/projects/${PROJETO}/config`).then((r) => r.ok, () => false);
if (!emulador) {
  console.error("Emulador não encontrado em 127.0.0.1. Rode antes: npm run emulators");
  process.exit(1);
}
const env = await initializeTestEnvironment({ projectId: PROJETO, firestore: { host: "127.0.0.1", port: 8080 } });
await env.clearFirestore();

/** Cria o login ou, se já existe, entra nele. Devolve o uid. */
async function login(email) {
  for (const acao of ["signUp", "signInWithPassword"]) {
    const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:${acao}?key=demo-chave`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: SENHA, returnSecureToken: true }),
    });
    if (r.ok) return (await r.json()).localId;
  }
  throw new Error(`Não foi possível criar ${email}. Reinicie o emulador.`);
}
const admin = await login("admin@teste.test");
const tecnico = await login("tecnico@teste.test");

const EQUIPE = ["Marina Duarte", "Rafael Nogueira", "Camila Prado", "Diego Farias"];
const UNIDADES = ["Unidade Aurora", "Unidade Cerrado", "Unidade Litoral"];
const PONTOS = [
  ["Recepção", "Administrativo"], ["Refeitório", "Convivência"], ["Almoxarifado", "Suprimentos"],
  ["Oficina", "Manutenção"], ["Doca de carga", "Expedição"], ["Sala elétrica", "Utilidades"],
  ["Portaria", "Segurança"], ["Laboratório", "Qualidade"],
];
const VEICULOS = ["Caminhão", "Caminhão", "Van de apoio", "Empilhadeira"];

const locais = UNIDADES.flatMap((unidade, u) => [
  ...PONTOS.map(([nome, setor], i) => ({ id: `ponto-${u}-${i}`, nome, tipo: "ponto", unidade, setor, observacao: null })),
  ...VEICULOS.map((v, i) => ({
    id: `veiculo-${u}-${i}`, nome: `${v} ${String(u * VEICULOS.length + i + 1).padStart(2, "0")}`,
    tipo: "veiculo", unidade, setor: "Frota", observacao: null,
  })),
]);
// Estes ficam sem extintor, para aparecer na lista de veículos sem extintor.
const vazios = new Set(["veiculo-0-1", "veiculo-1-3", "veiculo-2-2"]);
const ocupados = locais.filter((l) => !vazios.has(l.id));

const agora = new Date();
const hoje = dataLocal(agora);
const dia = (n) => somarDias(hoje, n);
const meioDia = (data) => new Date(`${data}T12:00`);
const inicioDoMes = new Date(agora.getFullYear(), agora.getMonth(), 1);
/** Em horário de trabalho, entre o dia 1 e agora: nunca no futuro, mesmo no dia 1. */
const noMes = (n) => {
  const d = new Date(inicioDoMes.getTime() + (agora - inicioDoMes) * ((n % 17) + 1) / 18);
  d.setHours(8 + (n % 9), (n * 7) % 60);
  return new Date(Math.max(inicioDoMes, Math.min(d, agora)));
};
const mesPassado = (n) => new Date(inicioDoMes.getTime() - ((n % 20) + 2) * 864e5);

// Números dos extintores em cada situação. Os demais estão em dia.
const FORA = [17, 52, 78, 95];
const MANUTENCAO = [23, 61, 88];
const VENCIDOS = [7, 14, 31, 46, 69, 83, 97];
const EM_BREVE = [4, 19, 27, 38, 55, 64, 72, 90];
const SEM_DATA = [12, 43, 74, 99];
const COM_PROBLEMA = [9, 35, 57, 81];
const REVISAR = [21, 48, 66];
const PROBLEMAS = [
  ["lacre", "Lacre rompido."], ["pressao", "Ponteiro abaixo da faixa verde."],
  ["sinalizacao", "Caixas empilhadas na frente do extintor."], ["partes", "Mangueira ressecada."],
];
const TIPOS = [
  ["pqs_abc", 6, "kg", "3-A:20-B:C"], ["co2", 6, "kg", "5-B:C"], ["pqs_abc", 4, "kg", "2-A:20-B:C"],
  ["agua", 10, "L", "2-A"], ["pqs_bc", 12, "kg", "20-B:C"], ["espuma", 10, "L", "2-A:10-B"],
];
const ITENS = ["lacre", "pressao", "partes", "cilindro", "instrucoes", "sinalizacao"];

const docs = [
  [`users/${admin}`, { role: "admin" }],
  [`users/${tecnico}`, { role: "tecnico" }],
  ["config/app", { nomesEquipe: EQUIPE, diasAviso: 30 }],
  ...locais.map(({ id, ...l }) => [`locais/${id}`, l]),
];
let inspecionados = 0;

for (let n = 1; n <= 100; n++) {
  const codigo = `EXT-${String(n).padStart(3, "0")}`;
  const caminho = `extintores/${codigo}`;
  const [tipo, carga, unidade, capacidadeExtintora] = TIPOS[n % TIPOS.length];
  const nome = EQUIPE[n % EQUIPE.length];
  const recarga = SEM_DATA.includes(n) ? null
    : dia(VENCIDOS.includes(n) ? -(3 + (n % 40)) : EM_BREVE.includes(n) ? 2 + (n % 27) : 45 + ((n * 13) % 300));
  const teste = SEM_DATA.includes(n) || n % 8 === 0 ? null : dia(120 + ((n * 37) % 1500));
  const situacao = FORA.includes(n) ? "fora_de_uso" : MANUTENCAO.includes(n) ? "em_manutencao" : "ativo";
  const x = {
    codigo, localId: ocupados[(n * 7) % ocupados.length].id, localDescricao: n % 5 === 0 ? "Ao lado da porta principal" : null,
    tipo, carga, unidade, capacidadeExtintora,
    patrimonio: `PAT-${4000 + n}`, fabricante: n % 2 ? "Fabricante Alfa" : "Fabricante Beta",
    numeroCilindro: `CIL-${70000 + n * 3}`, anoFabricacao: 2018 + (n % 7), seloInmetro: `SL-${100000 + n * 11}`,
    ultimaRecarga: recarga && somarDias(recarga, -365), proximaRecarga: recarga,
    ultimoTesteHidrostatico: teste && somarDias(teste, -1826), proximoTesteHidrostatico: teste,
    situacao, situacaoInspecao: null, ultimaInspecao: null, ultimaInspecaoId: null,
    datasParaRevisar: false, ultimoHistoricoId: null,
    criadoEm: meioDia(dia(-720)), atualizadoEm: meioDia(dia(-720)), atualizadoPor: admin,
  };

  /** Item do histórico. O extintor passa a apontar para o último. */
  function historico(id, data, origem, alteracoes) {
    x.ultimoHistoricoId = id;
    x.atualizadoEm = data;
    x.atualizadoPor = tecnico;
    docs.push([`${caminho}/historico/${id}`, {
      data, uid: tecnico, alteradoPor: nome, origem,
      alteracoes: alteracoes.map(([campo, valorAntigo, valorNovo]) => ({ campo, valorAntigo, valorNovo })),
    }]);
  }

  // Recarga feita há um ano, na data que a ficha mostra como última.
  if (n % 7 === 0 && x.ultimaRecarga && x.ultimaRecarga <= hoje) {
    const antes = somarDias(x.ultimaRecarga, -365);
    const id = `man-${codigo}`;
    historico(id, meioDia(x.ultimaRecarga), "manutencao", [
      ["ultimaRecarga", antes, x.ultimaRecarga], ["proximaRecarga", x.ultimaRecarga, x.proximaRecarga],
    ]);
    docs.push([`${caminho}/manutencoes/${id}`, {
      data: meioDia(x.ultimaRecarga), uid: tecnico, registradoPor: nome, tipo: "nivel2_recarga",
      dataServico: x.ultimaRecarga, proximaData: x.proximaRecarga, proximaRecarga: null,
      empresa: "Recargas Exemplo", numeroOS: `OS-${2000 + n}`, observacao: null, novoCodigo: null,
    }]);
  }
  if (situacao !== "ativo")
    historico(`sit-${codigo}`, meioDia(dia(-(n % 25) - 1)), "edicao", [["situacao", "ativo", situacao]]);

  const revisar = REVISAR.includes(n);
  const problema = COM_PROBLEMA.includes(n) ? PROBLEMAS[COM_PROBLEMA.indexOf(n)] : null;
  const noMesAtual = situacao !== "fora_de_uso" && (n % 5 < 3 || revisar || !!problema);
  // Quem falta neste mês foi inspecionado no anterior, menos alguns que nunca foram.
  if (situacao !== "fora_de_uso" && n % 11 !== 3) {
    const data = noMesAtual ? noMes(n) : mesPassado(n);
    const id = `insp-${codigo}`;
    const checklist = Object.fromEntries(ITENS.map((i) => [i, problema?.[0] === i ? "problema" : "ok"]));
    const resultado = problema ? "atencao" : "ok";
    Object.assign(x, { ultimaInspecao: data, ultimaInspecaoId: id, situacaoInspecao: resultado });
    let datasAlteradas = null;
    let datasAnteriores = null;
    if (revisar) {
      // A etiqueta mostrava uma data diferente da cadastrada.
      datasAlteradas = { proximaRecarga: x.proximaRecarga };
      datasAnteriores = { proximaRecarga: somarDias(x.proximaRecarga, -31) };
      x.datasParaRevisar = true;
      historico(`rev-${codigo}`, data, "inspecao", [["proximaRecarga", datasAnteriores.proximaRecarga, x.proximaRecarga]]);
    }
    docs.push([`${caminho}/inspecoes/${id}`, {
      data, uid: tecnico, inspecionadoPor: nome, checklist, resultado, observacao: problema?.[1] ?? null,
      datasAlteradas, datasAnteriores,
    }]);
    if (noMesAtual) inspecionados++;
  }
  docs.push([caminho, x]);
}

const emUso = 100 - FORA.length;
assert(inspecionados / emUso > 0.55 && inspecionados / emUso < 0.7, "a conta do mês saiu do esperado");
assert(docs.every(([, d]) => !(d.data > agora || d.ultimaInspecao > agora)), "há momento no futuro");

await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await Promise.all(docs.map(([caminho, dados]) => db.doc(caminho).set(dados)));
});
await env.cleanup();
console.log(`${locais.length} locais, 100 extintores, ${inspecionados} de ${emUso} inspecionados no mês.`);
console.log(`Logins: admin@teste.test e tecnico@teste.test, senha ${SENHA}`);
