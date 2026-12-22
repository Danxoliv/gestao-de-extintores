import { Marca } from "./(protegido)/icone";

export function SemConfiguracao() {
  return (
    <main className="tela">
      <Marca />
      <div className="cartao flex flex-col gap-4">
        <h1 className="text-2xl font-bold">App não configurado</h1>
        <p role="alert">
          Faltam os dados do Firebase. Copie o arquivo .env.example para .env.local,
          preencha os valores e reinicie o app.
        </p>
      </div>
    </main>
  );
}
