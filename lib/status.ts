// Situação de vencimento, calculada na tela e nunca gravada.
import type { Extintor, Local } from "./tipos.ts";

export type Status = "vencido" | "vence_em_breve" | "sem_data" | "em_dia";
export const ROTULOS_STATUS: Record<Status, string> = {
  vencido: "⚠ Vencido",
  vence_em_breve: "Vence em breve",
  sem_data: "Sem data",
  em_dia: "Em dia",
};
/** atencao, datas_alteradas e inspecao_pendente são marcas que se somam ao status. */
export type Contador = Status | "atencao" | "datas_alteradas" | "inspecao_pendente";

type Datas = Pick<Extintor, "proximaRecarga" | "proximoTesteHidrostatico">;

/** A data mais próxima entre a recarga e o teste hidrostático. */
export function vencimento(x: Datas): { data: string | null; hidrostatico: boolean } {
  const { proximaRecarga: r, proximoTesteHidrostatico: t } = x;
  return t && (!r || t < r) ? { data: t, hidrostatico: true } : { data: r || null, hidrostatico: false };
}

/** Conta em UTC: o fuso e o horário de verão não mudam o dia. */
export function somarDias(data: string, dias: number): string {
  const [a, m, d] = data.split("-").map(Number);
  const r = new Date(Date.UTC(a, m - 1, d + dias));
  return `${r.getUTCFullYear()}-${String(r.getUTCMonth() + 1).padStart(2, "0")}-${String(r.getUTCDate()).padStart(2, "0")}`;
}

export function statusDe(x: Datas, hoje: string, diasAviso: number): Status {
  const { data } = vencimento(x);
  if (data && data < hoje) return "vencido";
  if (data && data <= somarDias(hoje, diasAviso)) return "vence_em_breve";
  return x.proximaRecarga ? "em_dia" : "sem_data";
}

/** Aviso só da ficha: hoje valeria para todos, então não é contador. */
export function testeSemData(x: Pick<Extintor, "situacao" | "proximoTesteHidrostatico">): boolean {
  return x.situacao !== "fora_de_uso" && !x.proximoTesteHidrostatico;
}

/** Sem inspeção no mês de `agora`, no fuso do aparelho. */
export function inspecaoPendente(x: Pick<Extintor, "situacao" | "ultimaInspecao">, agora: Date): boolean {
  if (x.situacao === "fora_de_uso") return false;
  // Null é "nunca": a inspeção é gravada em transação, que só chega à tela já com o horário do servidor.
  return !x.ultimaInspecao || x.ultimaInspecao.toDate() < new Date(agora.getFullYear(), agora.getMonth(), 1);
}

/** Contador e lista saem daqui, para os números sempre baterem. Fora de uso não conta. */
export function doContador<T extends Datas & Pick<Extintor, "situacao" | "situacaoInspecao" | "datasParaRevisar" | "ultimaInspecao">>(
  lista: readonly T[],
  contador: Contador,
  hoje: string,
  diasAviso: number,
): T[] {
  return lista.filter((x) => {
    if (x.situacao === "fora_de_uso") return false;
    if (contador === "atencao") return x.situacaoInspecao === "atencao";
    if (contador === "datas_alteradas") return !!x.datasParaRevisar;
    if (contador === "inspecao_pendente") return inspecaoPendente(x, new Date(`${hoje}T12:00`));
    return statusDe(x, hoje, diasAviso) === contador;
  });
}

export function veiculosSemExtintor<T extends Pick<Local, "tipo"> & { id: string }>(
  locais: readonly T[],
  extintores: readonly Pick<Extintor, "localId" | "situacao">[],
): T[] {
  const comExtintor = new Set(extintores.filter((x) => x.situacao !== "fora_de_uso").map((x) => x.localId));
  return locais.filter((l) => l.tipo === "veiculo" && !comExtintor.has(l.id));
}

/** Vencimento mais antigo primeiro, sem data no fim; empate pelo código. */
export function porVencimento(a: Datas & { id: string }, b: Datas & { id: string }): number {
  const [da, db] = [vencimento(a).data ?? "9999-99-99", vencimento(b).data ?? "9999-99-99"];
  return da.localeCompare(db) || a.id.localeCompare(b.id, "pt-BR", { numeric: true });
}
