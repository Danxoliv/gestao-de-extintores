"use client";

import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, type Auth } from "firebase/auth";
import { FirebaseError } from "firebase/app";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { caminhoInterno } from "@/lib/caminho";
import { auth } from "@/lib/firebase";
import { Marca } from "../(protegido)/icone";
import { SemConfiguracao } from "../sem-configuracao";

const CREDENCIAL_RUIM = [
  "auth/invalid-credential",
  "auth/invalid-email",
  "auth/user-not-found",
  "auth/wrong-password",
  "auth/user-disabled",
];

function mensagem(erro: unknown) {
  const codigo = erro instanceof FirebaseError ? erro.code : "";
  if (codigo === "auth/network-request-failed") {
    return "Sem conexão. Confira a internet e tente de novo.";
  }
  if (CREDENCIAL_RUIM.includes(codigo)) return "E-mail ou senha incorretos.";
  return "Não foi possível entrar agora. Tente de novo em alguns minutos.";
}

// A mesma mensagem com ou sem cadastro: a tela não revela quem tem conta.
const LINK_ENVIADO =
  "Se este e-mail estiver cadastrado, você receberá um link para criar a senha. Confira também o spam.";

const ERRO_DO_LINK: Record<string, string> = {
  "auth/invalid-email": "E-mail inválido. Confira o endereço.",
  "auth/network-request-failed": "Sem conexão. Confira a internet e tente de novo.",
  "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
};

// Fora do componente: o lint recusa alterar uma propriedade de um valor recebido por props.
function enviarLink(conexao: Auth, email: string) {
  conexao.languageCode = "pt";
  return sendPasswordResetEmail(conexao, email);
}

function RecuperarSenha({ conexao, inicial, onVoltar }: { conexao: Auth; inicial: string; onVoltar: (email: string) => void }) {
  const [email, setEmail] = useState(inicial);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState("");
  const [erro, setErro] = useState("");

  async function enviar(evento: React.FormEvent) {
    evento.preventDefault();
    setAviso("");
    setErro("");
    setEnviando(true);
    try {
      await enviarLink(conexao, email);
      setAviso(LINK_ENVIADO);
    } catch (e) {
      const proprio = ERRO_DO_LINK[e instanceof FirebaseError ? e.code : ""];
      if (proprio) setErro(proprio);
      else setAviso(LINK_ENVIADO);
    }
    setEnviando(false);
  }

  return (
    <main className="tela">
      <Marca />
      <form method="post" onSubmit={enviar} className="cartao flex flex-col gap-4">
        <h1 className="text-2xl font-bold">Esqueci minha senha</h1>
        <label>
          E-mail
          <input
            className="campo"
            type="email"
            autoComplete="username"
            required
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {erro && (
          <p role="alert" className="font-semibold text-erro">
            {erro}
          </p>
        )}
        <p role="status">{aviso}</p>
        <button className="botao" disabled={enviando}>
          {enviando ? "Enviando..." : "Enviar link"}
        </button>
        <button type="button" className="botao-2" onClick={() => onVoltar(email)}>
          Voltar para entrar
        </button>
      </form>
    </main>
  );
}

function Formulario() {
  const router = useRouter();
  const destino = caminhoInterno(useSearchParams().get("voltar"));
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [email, setEmail] = useState("");
  const [recuperando, setRecuperando] = useState(false);

  // Cobre tanto o login feito agora quanto quem já estava conectado.
  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, (usuario) => {
      if (usuario) router.replace(destino);
    });
  }, [router, destino]);

  if (!auth) return <SemConfiguracao />;
  const conexao = auth;

  async function entrar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const dados = new FormData(evento.currentTarget);
    setErro("");
    setEnviando(true);
    try {
      await signInWithEmailAndPassword(
        conexao,
        String(dados.get("email")),
        String(dados.get("senha")),
      );
    } catch (e) {
      setErro(mensagem(e));
      setEnviando(false);
    }
  }

  if (recuperando)
    return (
      <RecuperarSenha
        conexao={conexao}
        inicial={email}
        onVoltar={(digitado) => {
          setEmail(digitado);
          setRecuperando(false);
        }}
      />
    );

  return (
    <main className="tela">
      <Marca />
      {/* method="post": se o JavaScript ainda não carregou, a senha não vai para a URL */}
      <form method="post" onSubmit={entrar} className="cartao flex flex-col gap-4">
        <h1 className="text-2xl font-bold">Controle de Extintores</h1>
        <label>
          E-mail
          <input
            className="campo"
            type="email"
            name="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Senha
          <input
            className="campo"
            type="password"
            name="senha"
            autoComplete="current-password"
            required
          />
        </label>
        {erro && (
          <p role="alert" className="font-semibold text-erro">
            {erro}
          </p>
        )}
        <button className="botao" disabled={enviando}>
          {enviando ? "Entrando..." : "Entrar"}
        </button>
        <button type="button" className="botao-2" disabled={enviando} onClick={() => setRecuperando(true)}>
          Esqueci minha senha
        </button>
      </form>
    </main>
  );
}

export default function Login() {
  return (
    <Suspense
      fallback={
        <main className="tela">
          <Marca />
          <p role="status" className="cartao">Carregando...</p>
        </main>
      }
    >
      <Formulario />
    </Suspense>
  );
}
