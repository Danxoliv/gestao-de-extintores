"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { normalizarCodigo } from "@/lib/codigo";
import { lerConfig, salvarConfig } from "@/lib/config";
import { auth, db } from "@/lib/firebase";
import { formatarData } from "@/lib/formato";
import { gravarImportacao, type Contagem, type ResultadoImportacao } from "@/lib/gravar-importacao";
import { comGrupos, gruposDeTipo, planejarImportacao, type Ajuste, type Ajustes, type GrupoTipo, type PlanoImportacao, type TipoAviso } from "@/lib/importar";
import type { LinhaBruta } from "@/lib/planilha";
import { agruparAvisos, comPendencia, dataLocal, faltantes, nomesNovos, pendencias, somarTentativa } from "@/lib/previa";
import { TIPOS_EXTINTOR, TIPOS_LOCAL, type Extintor, type Local } from "@/lib/tipos";
import { AvisoCache, espera, MensagemErro, Tela, useConfig, useEnvio } from "../comum";
import { useColecao, type Leitura } from "../dados";
import { Icone } from "../icone";
import { Descartar, useProtecao } from "../protecao";
import { useSessao } from "../sessao";

const TITULOS: Record<TipoAviso, string> = {
  patrimonio_repetido: "Patrimônio repetido",
  serie_repetida: "Número de série repetido",
  sem_recarga: "Sem data de recarga",
  apto_vencido: "Apto, mas vencido",
  setor_incomum: "Setor em unidade diferente da habitual",
  sem_extintor: "Sem extintor",
  tipo_desconhecido: "Tipo desconhecido",
  valor_desconhecido: "Valor não reconhecido",
  veiculo_divergente: "Veículo com dados diferentes",
};

type Escolhas = Readonly<Record<string, Ajuste["tipo"]>>;

const contar = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export default function Importar() {
  const locais = useColecao<Local>("locais");
  const extintores = useColecao<Extintor>("extintores");
  const { enviando, erro, enviar, limparErro } = useEnvio();
  const [linhas, setLinhas] = useState<LinhaBruta[] | null>(null);
  const [lendo, setLendo] = useState(false);
  const [erroArquivo, setErroArquivo] = useState("");
  const [ajustes, setAjustes] = useState<Ajustes>({});
  /** Tipo escolhido para cada valor não reconhecido da planilha. */
  const [escolhas, setEscolhas] = useState<Escolhas>({});
  /** O plano que está sendo gravado. A partir daí os dados ao vivo não mudam a tela. */
  const [gravando, setGravando] = useState<PlanoImportacao | null>(null);
  const [progresso, setProgresso] = useState({ feitos: 0, total: 0 });
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);
  const pedido = useRef(0);
  const falhou = !!resultado && [...resultado.locais.falhas, ...resultado.extintores.falhas].length > 0;
  /** Arquivo escolhido com ajustes na tela: só é lido depois de a pessoa descartar os atuais. */
  const outro = useRef<File>(undefined);
  const ajustado = Object.values(ajustes).some((a) => a.tipo || a.excluir) || Object.values(escolhas).some(Boolean);
  const { botao, ...protecao } = useProtecao(!!linhas && (!resultado || falhou), () => void escolher(outro.current));

  // Guarda a última leitura confirmada pelo servidor: uma queda de conexão não apaga a prévia.
  const pronta = (l: Leitura<unknown>) => !l.carregando && !l.erro && !l.doCache;
  const confirmado = pronta(locais) && pronta(extintores);
  const [base, setBase] = useState<{ locais: typeof locais.dados; extintores: typeof extintores.dados } | null>(null);
  if (confirmado && !gravando && (base?.locais !== locais.dados || base.extintores !== extintores.dados))
    setBase({ locais: locais.dados, extintores: extintores.dados });

  const hoje = dataLocal();
  const calculado = useMemo(() => {
    if (!linhas || !base) return null;
    const codigos = base.extintores.map((e) => e.id);
    const grupos = gruposDeTipo(linhas, codigos, ajustes);
    return {
      grupos,
      plano: planejarImportacao(linhas, { locais: base.locais, codigos }, hoje, comGrupos(ajustes, grupos, escolhas)),
    };
  }, [linhas, base, hoje, ajustes, escolhas]);
  const plano = gravando ?? calculado?.plano;
  /** Sem os ajustes, para nenhuma linha mudar de lugar ao ser ajustada. */
  const ordenadas = useMemo(() => {
    if (!linhas || !base) return [];
    const { ignorados } = planejarImportacao(linhas, { locais: base.locais, codigos: base.extintores.map((e) => e.id) }, hoje);
    const pendentes = new Set(ignorados.filter(comPendencia).map((i) => i.linha));
    return [...linhas.filter((l) => pendentes.has(l.linha)), ...linhas.filter((l) => !pendentes.has(l.linha))];
  }, [linhas, base, hoje]);

  useEffect(() => {
    if (!enviando) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [enviando]);

  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return;
    const meu = ++pedido.current;
    setLinhas(null);
    setAjustes({});
    setEscolhas({});
    setErroArquivo("");
    limparErro();
    setLendo(true);
    let leitor: typeof import("@/lib/planilha") | undefined;
    try {
      leitor = await import("@/lib/planilha");
      const lidas = leitor.lerPlanilha(await arquivo.arrayBuffer());
      if (meu === pedido.current) setLinhas(lidas);
    } catch (e) {
      if (meu !== pedido.current) return;
      setErroArquivo(
        !leitor
          ? "Não foi possível carregar o leitor de planilhas. Confira a internet, recarregue a página e tente de novo."
          : e instanceof Error && e.name === "ErroDados"
            ? e.message
            : "Não foi possível ler o arquivo. Escolha o arquivo de novo.",
      );
    }
    if (meu === pedido.current) setLendo(false);
  }

  function gravar(lote: Pick<PlanoImportacao, "locais" | "extintores">, anterior: ResultadoImportacao | null) {
    void enviar(async () => {
      setProgresso({ feitos: 0, total: lote.locais.length + lote.extintores.length });
      const novo = await gravarImportacao(db!, lote, auth!.currentUser!.uid, (feitos, total) =>
        setProgresso({ feitos, total }),
      );
      setResultado(anterior ? somarTentativa(anterior, novo) : novo);
    });
  }

  function importar(p: PlanoImportacao) {
    const texto =
      `Gravar ${contar(p.extintores.length, "extintor", "extintores")} e ${contar(p.locais.length, "local", "locais")}?\n` +
      "Códigos que já existem nunca são sobrescritos.";
    if (!window.confirm(texto)) return;
    // Sem internet, enviar nem começa: a prévia continua viva.
    if (navigator.onLine) setGravando(p);
    gravar(p, null);
  }

  const aguardando = espera(locais, extintores);
  const faltam = plano ? pendencias(plano.ignorados) : [];
  const nada = plano && plano.extintores.length + plano.locais.length === 0;

  return (
    <Tela titulo="Importar planilha" voltar={!enviando && "/"} menu={!linhas}>
      {protecao.perguntando && <Descartar protecao={protecao} enviando={enviando} />}
      <div hidden={protecao.perguntando} className="flex flex-col gap-4">
        {!gravando && (
          <label className="cartao block">
            Arquivo da planilha (.xlsx ou .csv)
            <input
              className="campo"
              type="file"
              accept=".xlsx,.csv"
              // Permite escolher o mesmo arquivo de novo depois de corrigi-lo.
              onClick={(e) => (e.currentTarget.value = "")}
              onChange={(e) => {
                const arquivo = e.target.files?.[0];
                if (!arquivo || !ajustado || resultado) return void escolher(arquivo);
                outro.current = arquivo;
                // Se a pessoa continuar, o campo não fica com o nome de um arquivo que não foi lido.
                e.target.value = "";
                protecao.cancelar();
              }}
            />
          </label>
        )}
        {lendo && <p role="status">Lendo o arquivo...</p>}
        {erroArquivo && <p role="alert" className="text-erro">{erroArquivo}</p>}

        {!gravando && aguardando}
        {!gravando && !aguardando && !confirmado && (
          <>
            <AvisoCache leitura={locais} />
            {!locais.doCache && <AvisoCache leitura={extintores} />}
          </>
        )}

        {resultado && (
          <Resultado
            resultado={resultado}
            enviando={enviando}
            onTentar={() => gravar(faltantes(gravando!, resultado), resultado)}
          />
        )}

        {plano && !resultado && <Previa plano={plano} total={linhas!.length} />}
        {!gravando && !!calculado?.grupos.length && (
          <TiposDaPlanilha grupos={calculado.grupos} escolhas={escolhas} onEscolher={setEscolhas} />
        )}

        {enviando && (
          <label role="status" className="cartao block">
            Gravando {progresso.feitos} de {progresso.total}. Não feche a página.
            <progress className="mt-1 block w-full" value={progresso.feitos} max={progresso.total} />
          </label>
        )}
        <MensagemErro erro={erro} />
        {plano && !resultado && (
          <>
            <button ref={botao} className="botao" disabled={enviando || !confirmado || !!nada} onClick={() => importar(plano)}>
              {enviando
                ? "Gravando..."
                : plano.extintores.length === 0 && plano.locais.length > 0
                  ? `Importar ${contar(plano.locais.length, "local", "locais")}`
                  : `Importar ${contar(plano.extintores.length, "extintor", "extintores")}`}
            </button>
            {!gravando && faltam.length > 0 && (
              <p role="status" className="flex items-center gap-2 font-semibold"><Icone nome="atencao" />{faltam.join(" ")}</p>
            )}
            {nada && faltam.length === 0 && <p>Não há nada novo para importar.</p>}
            <Linhas plano={plano} linhas={ordenadas} escolhas={escolhas} grupos={calculado?.grupos ?? []} locais={base!.locais} ajustes={ajustes} travado={!!gravando} onAjustar={setAjustes} />
          </>
        )}
        {plano && <NomesDaEquipe sugeridos={plano.nomesEquipe} />}
      </div>
    </Tela>
  );
}

function Previa({ plano, total }: { plano: PlanoImportacao; total: number }) {
  const veiculos = plano.locais.filter((l) => l.tipo === "veiculo").length;
  const totais = [
    ["Linhas lidas", total],
    ["Extintores a criar", plano.extintores.length],
    ["Veículos a criar", veiculos],
    ["Pontos fixos a criar", plano.locais.length - veiculos],
    ["Linhas ignoradas", plano.ignorados.length],
  ] as const;

  return (
    <>
      <h2 className="text-xl font-bold">Prévia</h2>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {totais.map(([nome, n]) => (
          <div key={nome} className="cartao rounded-m p-3.5">
            <dt className="text-sm text-suave">{nome}</dt>
            <dd className="text-2xl font-bold tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>

      {plano.avisos.length > 0 && <h2 className="text-xl font-bold">Avisos</h2>}
      {agruparAvisos(plano.avisos).map((g) => (
        <details key={g.tipo} className="sanfona bg-cartao">
          <summary>
            {TITULOS[g.tipo]}:{" "}
            {(g.tipo === "patrimonio_repetido" || g.tipo === "serie_repetida") &&
              `${contar(g.valores, "valor", "valores")}, `}
            {contar(g.avisos.length, "linha", "linhas")}
            <Icone nome="seta" />
          </summary>
          <ul className="flex flex-col gap-2">
            {g.avisos.map((a, i) => (
              <li key={i}>
                <strong>Linha {a.linha}</strong>
                {a.codigo && ` (${a.codigo})`}: {a.mensagem}
                {a.valor && ` Na planilha: ${a.valor}`}
              </li>
            ))}
          </ul>
        </details>
      ))}

      {plano.ignorados.length > 0 && (
        <details className="sanfona bg-cartao">
          <summary>Linhas ignoradas: {plano.ignorados.length}<Icone nome="seta" /></summary>
          <ul className="flex flex-col gap-2">
            {plano.ignorados.map((i) => (
              <li key={i.linha}>
                <strong>Linha {i.linha}</strong>
                {i.codigo && ` (${i.codigo})`}: {i.mensagem}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** Uma escolha por valor não reconhecido, em vez de uma por linha. */
function TiposDaPlanilha({ grupos, escolhas, onEscolher }: {
  grupos: GrupoTipo[];
  escolhas: Escolhas;
  onEscolher: React.Dispatch<React.SetStateAction<Escolhas>>;
}) {
  return (
    <section aria-label="Tipos não reconhecidos" className="cartao flex flex-col gap-4">
      <h2 className="text-xl font-bold">Tipos não reconhecidos</h2>
      <p>A escolha vale para todas as linhas iguais. Em Linhas da planilha, você pode mudar uma linha só.</p>
      {grupos.map(({ chave, valor, linhas }) => (
        <label key={chave}>
          {valor ? `"${valor}"` : "Sem tipo"} em {contar(linhas.length, "linha", "linhas")}: qual tipo?
          <select
            className="campo"
            value={escolhas[chave] ?? ""}
            onChange={(e) => onEscolher((t) => ({ ...t, [chave]: (e.target.value || undefined) as Ajuste["tipo"] }))}
          >
            <option value="">Escolha</option>
            <OpcoesTipo />
          </select>
        </label>
      ))}
    </section>
  );
}

const OpcoesTipo = () => (
  <>
    {Object.entries(TIPOS_EXTINTOR).map(([v, texto]) => (
      <option key={v} value={v}>{texto}</option>
    ))}
    <option value="sem_extintor">Sem extintor</option>
  </>
);

/**
 * Todas as linhas, primeiro as que chegaram com pendência: nenhuma muda de lugar ao ser ajustada, e toda escolha pode
 * ser desfeita.
 */
function Linhas({
  plano, linhas, grupos, escolhas, locais, ajustes, travado, onAjustar,
}: {
  plano: PlanoImportacao;
  linhas: LinhaBruta[];
  grupos: GrupoTipo[];
  escolhas: Escolhas;
  locais: (Local & { id: string })[];
  ajustes: Ajustes;
  travado: boolean;
  onAjustar: React.Dispatch<React.SetStateAction<Ajustes>>;
}) {
  const nomes = new Map([...locais, ...plano.locais].map((l) => [l.id, l]));
  const extintores = new Map(plano.extintores.map((e) => [e.linha, e]));
  const ignorados = new Map(plano.ignorados.map((i) => [i.linha, i]));
  const doGrupo = new Map(grupos.flatMap((g) => g.linhas.map((n) => [n, escolhas[g.chave]] as const)));
  const nomeTipo = (t: Ajuste["tipo"]) => (t === "sem_extintor" ? "Sem extintor" : t && TIPOS_EXTINTOR[t]);
  const mudar = (linha: number, a: Ajuste) => onAjustar((t) => ({ ...t, [linha]: { ...t[linha], ...a } }));

  return (
    <fieldset disabled={travado} className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-xl font-bold">Linhas da planilha</legend>
      <ul className="flex flex-col gap-2">
        {linhas.map((l) => {
          const e = extintores.get(l.linha);
          const ignorado = ignorados.get(l.linha);
          const local = e && nomes.get(e.localId);
          const excluida = !!ajustes[l.linha]?.excluir;
          const codigo = normalizarCodigo(String(l.numero ?? "")) ?? `Nº ${l.numero ?? "não informado"}`;
          const fixa = ignorado?.motivo === "ja_existe" || ignorado?.motivo === "codigo_invalido";
          return (
            <li key={l.linha} className="cartao flex flex-col gap-2 rounded-m p-4">
              <p>
                <strong>{codigo}</strong> · linha {l.linha}
              </p>
              {e ? (
                <p>
                  {TIPOS_EXTINTOR[e.tipo]}
                  <br />
                  {local ? `${local.nome} (${TIPOS_LOCAL[local.tipo]})` : "Local excluído"}
                  <br />
                  Próxima recarga: {formatarData(e.proximaRecarga)}
                </p>
              ) : (
                <p>
                  {[l.referencia, l.patrimonio].filter(Boolean).join(" · ")}
                  <br />
                  <strong>{ignorado ? `Ignorada: ${ignorado.mensagem}` : "Sem extintor: só o local."}</strong>
                </p>
              )}
              {!fixa && !excluida && (
                <label>
                  Tipo
                  <select
                    className="campo"
                    value={ajustes[l.linha]?.tipo ?? ""}
                    onChange={(ev) => mudar(l.linha, { tipo: (ev.target.value || undefined) as Ajuste["tipo"] })}
                  >
                    <option value="">
                      Da planilha: {l.tipo ?? "Não informado"}{doGrupo.get(l.linha) && ` (${nomeTipo(doGrupo.get(l.linha))})`}
                    </option>
                    <OpcoesTipo />
                  </select>
                </label>
              )}
              {(!fixa || excluida) && (
                <button
                  type="button"
                  className="botao-2"
                  onClick={() => mudar(l.linha, { excluir: !excluida })}
                  aria-label={`${excluida ? "Incluir de novo" : "Excluir da importação"}: linha ${l.linha}`}
                >
                  {excluida ? "Incluir de novo" : "Excluir da importação"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

function Resultado({ resultado, enviando, onTentar }: { resultado: ResultadoImportacao; enviando: boolean; onTentar: () => void }) {
  const partes: [string, Contagem][] = [["Locais", resultado.locais], ["Extintores", resultado.extintores]];
  const falhou = partes.some(([, c]) => c.falhas.length > 0);

  return (
    <>
      <h2 className="text-xl font-bold">Resultado</h2>
      <p role="status">{falhou ? "A importação terminou com falhas." : "Importação concluída."}</p>
      {partes.map(([nome, c]) => (
        <section key={nome} className="cartao">
          <h3 className="font-bold">{nome}</h3>
          <p>
            Criados: {c.criados} · Já existiam: {c.pulados} · Falharam: {c.falhas.length}
          </p>
          {c.falhas.length > 0 && (
            <ul className="list-disc pl-5 text-erro">
              {c.falhas.map((f) => (
                <li key={f.linha}>
                  Linha {f.linha}, {f.nome}: {f.motivo}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {falhou && (
        <button type="button" className="botao" disabled={enviando} onClick={onTentar}>
          Tentar de novo o que faltou
        </button>
      )}
      {!enviando && <Link href="/" className="botao-2">Voltar ao início</Link>}
    </>
  );
}

/** Só admin. Acrescenta à lista atual os responsáveis citados na planilha; nunca sozinho. */
function NomesDaEquipe({ sugeridos }: { sugeridos: string[] }) {
  const { role } = useSessao();
  const config = useConfig();
  const { enviando, erro, enviar } = useEnvio();
  const [salvo, setSalvo] = useState(false);
  if (role !== "admin" || config.carregando || config.erro) return null;
  const novos = nomesNovos(config.nomesEquipe, sugeridos);
  if (novos.length === 0) return salvo ? <p role="status">Nomes adicionados à equipe.</p> : null;

  return (
    <section className="cartao flex flex-col gap-2">
      <h2 className="text-xl font-bold">Nomes da equipe</h2>
      <p>A planilha cita nomes que não estão na lista (opcional): {novos.join(", ")}.</p>
      <MensagemErro erro={erro} />
      <button
        type="button"
        className="botao-2"
        disabled={enviando}
        onClick={() =>
          void enviar(async () => {
            const atual = await lerConfig(db!);
            await salvarConfig(db!, {
              nomesEquipe: [...atual.nomesEquipe, ...nomesNovos(atual.nomesEquipe, sugeridos)],
              diasAviso: atual.diasAviso,
            }, atual);
            setSalvo(true);
          })
        }
      >
        {enviando ? "Adicionando..." : "Adicionar à equipe"}
      </button>
    </section>
  );
}
