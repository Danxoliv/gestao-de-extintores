"use client";

import { onAuthStateChanged, signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { auth, db } from "@/lib/firebase";
import { SemConfiguracao } from "../sem-configuracao";
import { Marca } from "./icone";
import { SessaoContext, type Role } from "./sessao";

type Estado =
  | { fase: "carregando" | "sem-permissao" | "erro" }
  | { fase: "ok"; role: Role };

function sair() {
  if (auth) void signOut(auth);
}

export default function Protegido({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [estado, setEstado] = useState<Estado>({ fase: "carregando" });
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    if (!auth || !db) return;
    const banco = db;
    let pedido = 0; // descarta leituras de um login que já mudou
    const parar = onAuthStateChanged(auth, async (usuario) => {
      const meu = ++pedido;
      setEstado({ fase: "carregando" });
      if (!usuario) {
        const voltar = window.location.pathname + window.location.search;
        router.replace(`/login?voltar=${encodeURIComponent(voltar)}`);
        return;
      }
      try {
        const role = (await getDoc(doc(banco, "users", usuario.uid))).data()?.role;
        if (meu !== pedido) return;
        setEstado(
          role === "admin" || role === "tecnico"
            ? { fase: "ok", role }
            : { fase: "sem-permissao" },
        );
      } catch {
        if (meu === pedido) setEstado({ fase: "erro" });
      }
    });
    return () => {
      pedido++;
      parar();
    };
  }, [router, tentativa]);

  if (!auth || !db) return <SemConfiguracao />;

  if (estado.fase === "ok") {
    return (
      <SessaoContext value={{ role: estado.role, sair }}>{children}</SessaoContext>
    );
  }

  if (estado.fase === "carregando") {
    return (
      <main className="tela">
        <Marca />
        <p role="status" className="cartao">Carregando...</p>
      </main>
    );
  }

  return (
    <main className="tela">
      <Marca />
      <div className="cartao flex flex-col gap-4">
        <p role="alert">
          {estado.fase === "erro"
            ? "Não foi possível verificar sua permissão. Confira a internet."
            : "Seu login ainda não tem permissão"}
        </p>
        {estado.fase === "erro" && (
          <button className="botao" onClick={() => setTentativa((n) => n + 1)}>
            Tentar de novo
          </button>
        )}
        <button className="botao" onClick={sair}>
          Sair
        </button>
      </div>
    </main>
  );
}
