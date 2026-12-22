"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { normalizarCodigo, proximoCodigo } from "@/lib/codigo";
import { cadastrarExtintor } from "@/lib/extintores";
import { auth, db } from "@/lib/firebase";
import type { CamposExtintor, Extintor } from "@/lib/tipos";
import { ErroDados } from "@/lib/validar";
import { espera, MensagemErro, Tela, useEnvio, useLocais, useMontado, entreTelas } from "../../comum";
import { useColecao } from "../../dados";
import { comErro, ErroCampo, useErros } from "../../erros";
import { FormExtintor } from "../../form-extintor";
import { Descartar, useProtecao } from "../../protecao";

function Novo() {
  const router = useRouter();
  /** ?codigo= e ?local=: sugestões de outras telas. */
  const params = useSearchParams();
  const locais = useLocais();
  const extintores = useColecao<Extintor>("extintores");
  const { enviando, erro, enviar } = useEnvio();
  const erros = useErros();
  /** null enquanto a pessoa não mexe: vale a sugestão. */
  const [codigo, setCodigo] = useState<string | null>(null);
  // Lista só do cache pode estar incompleta e sugerir um código já usado.
  let sugestao = "";
  let semCodigo: unknown;
  try {
    const pedido = normalizarCodigo(params.get("codigo") ?? "");
    // O código pedido é o da etiqueta na mão: nunca vira outro. Se já existe, salvar avisa no campo.
    if (pedido) sugestao = pedido;
    else if (!extintores.doCache) sugestao = proximoCodigo(extintores.dados.map((x) => x.id));
  } catch (e) {
    semCodigo = e;
  }
  const localId = locais.dados.find((l) => l.id === params.get("local"))?.id;
  const montado = useMontado();
  const [mexeu, setMexeu] = useState(false);
  /** Os filtros que a lista tinha. */
  const [consulta] = useState(() => entreTelas.consulta);
  const { botao, ...protecao } = useProtecao(mexeu, () => router.push(`/${consulta}`));
  const escolhido = codigo ?? sugestao;

  const salvar = (dados: CamposExtintor) => {
    // Congela: depois de uma falha, o código não pula para a próxima sugestão.
    setCodigo(escolhido);
    void enviar(async () => {
      try {
        const criado = await cadastrarExtintor(db!, { ...dados, codigo: escolhido }, auth!.currentUser!.uid);
        if (montado.current) {
          entreTelas.focarTitulo = true;
          router.replace(`/e/${criado}${consulta}`);
        }
        return true;
      } catch (e) {
        if (!(e instanceof ErroDados) || e.motivo !== "ja_existe") throw e;
        erros.mostrar({ codigo: e.message });
      }
    });
  };

  const aguardando = espera(locais, extintores);
  return (
    <Tela titulo="Novo extintor" voltar={`/${consulta}`} menu={!mexeu} foco={!aguardando}>
      {aguardando ??
        (locais.dados.length === 0 ? (
          <div className="cartao flex flex-col gap-4">
            <p>Cadastre um local antes do primeiro extintor.</p>
            <Link className="botao text-center" href="/locais">Ir para Locais</Link>
          </div>
        ) : (
          <>
            <div hidden={protecao.perguntando} className="cartao flex flex-col gap-4" onChange={() => setMexeu(true)}>
              <FormExtintor
                inicial={{ localId }}
                locais={locais.dados}
                enviando={enviando}
                onSalvar={salvar}
                botaoRef={botao}
                erros={erros}
                outrosErros={{ codigo: !normalizarCodigo(escolhido) && "Código inválido. Use um número, como 041." }}
              >
                <div>
                  <label>
                    Código
                    <input name="codigo" {...comErro("codigo", erros.de("codigo"))} className="campo" required value={escolhido} onChange={(e) => setCodigo(e.target.value)} />
                  </label>
                  <ErroCampo nome="codigo" erro={erros.de("codigo")} />
                </div>
                <MensagemErro erro={erro ?? semCodigo} />
              </FormExtintor>
              <button type="button" className="botao-2" disabled={enviando} onClick={protecao.cancelar}>Cancelar</button>
            </div>
            {protecao.perguntando && <Descartar protecao={protecao} enviando={enviando} />}
          </>
        ))}
    </Tela>
  );
}

export default function Pagina() {
  return (
    <Suspense>
      <Novo />
    </Suspense>
  );
}
