# Controle de Extintores

> **English summary**
> Web app for tracking fire extinguishers: expiry dates, monthly inspections, maintenance, locations and QR labels.
> Built with Next.js 16, React 19, Firebase (Auth, Firestore, security rules) and Tailwind CSS 4.
> The interface and docs are in Brazilian Portuguese. All data shown here is fictitious.

Aplicativo web para a equipe que cuida dos extintores de uma organização: mostra o que está vencido, registra a inspeção do mês pelo celular e guarda o histórico de cada cilindro. Funciona no computador e no celular, com pontos fixos e veículos.

![Início no computador: vencidos, inspeção do mês e outras situações](docs/inicio-computador.jpg)

Todos os dados das imagens são fictícios.

## O problema

Controlar extintores em planilha deixa três perguntas difíceis de responder: o que vence em breve, o que ainda falta inspecionar neste mês e quem mudou cada data. Além disso, a conferência acontece longe da mesa, ao lado do cilindro.

## O que faz

- Painel com vencidos, vencem em breve, em dia, sem data, com problema, datas para revisar e veículos sem extintor.
- Inspeção mensal com checklist de 6 itens e conferência das datas da etiqueta.
- Manutenção, substituição, troca de local e edição, com histórico e opção de desfazer uma alteração.
- Etiquetas com QR Code em folhas A4.
- Importação de planilha (.xlsx ou .csv) com prévia, e exportação para Excel.
- Dois perfis, técnico e administrador. Só o administrador exclui registros e muda a configuração.

## Telas

<p>
  <img src="docs/inicio-celular.jpg" width="260" alt="Início no celular">
  <img src="docs/ficha-vencida-celular.jpg" width="260" alt="Ficha de um extintor vencido no celular">
  <img src="docs/inspecao-celular.jpg" width="260" alt="Inspeção em andamento no celular">
</p>

Pendentes do mês, agrupados por local:

![Lista de inspeções pendentes agrupada por local](docs/pendentes-computador.jpg)

Etiquetas:

![Seleção e prévia das etiquetas com QR Code](docs/etiquetas-computador.jpg)

## Destaques técnicos

**O histórico é exigido pelo banco, não só pela tela.** As regras só aceitam uma mudança nos dados do extintor se o item de histórico nascer no mesmo lote (inspeção sem mudança de data e a marca de "revisado" são as exceções previstas). Histórico, inspeção e manutenção não podem ser editados. As regras garantem que o item existe e não muda depois; o texto dele é montado pelo app. [`firestore.rules`](firestore.rules), [`lib/historico.ts`](lib/historico.ts)

**Conflito entre duas pessoas.** Cada alteração compara o que a pessoa viu ao abrir o formulário com o que está no banco, dentro de uma transação. Se outra pessoa mudou um desses campos, nada é gravado e o que foi digitado continua na tela. Repetir o envio depois de uma resposta perdida não duplica o registro. [`lib/historico.ts`](lib/historico.ts), [`lib/manutencao.ts`](lib/manutencao.ts)

**Formulário preenchido não se perde.** O app pergunta antes de descartar ao clicar em um link, cancelar, fechar a página ou usar o Voltar do navegador. O Voltar precisa ser ouvido antes do roteador do Next, por isso há um arquivo de instrumentação. [`app/(protegido)/protecao.tsx`](app/(protegido)/protecao.tsx), [`instrumentation-client.ts`](instrumentation-client.ts)

**Próximo pendente por percurso.** Depois de salvar uma inspeção, o app sugere primeiro o que falta no mesmo local, depois na mesma unidade, depois o resto, para evitar idas e voltas. [`lib/filtro.ts`](lib/filtro.ts)

**Etiqueta só com o código.** O QR leva apenas o código (ex.: `EXT-041`), sem local nem endereço do sistema: o cilindro pode mudar de lugar, e o sistema de endereço, sem reimprimir. A câmera do celular mostra o código, e a pessoa o digita no app. [`lib/etiquetas.ts`](lib/etiquetas.ts)

**Importação com prévia.** O planejamento é uma função pura: recebe as linhas e os ajustes e devolve o que seria criado, os avisos e as linhas ignoradas, sem gravar nada. Isso permite revisar antes e testar sem banco. Repetir a importação não sobrescreve o que já existe. [`lib/importar.ts`](lib/importar.ts), [`lib/gravar-importacao.ts`](lib/gravar-importacao.ts)

**Datas como texto (`AAAA-MM-DD`).** Uma data de validade é um dia do calendário, não um instante; como texto, o fuso horário não a desloca e a comparação é direta. [`lib/formato.ts`](lib/formato.ts), [`lib/status.ts`](lib/status.ts)

**Situação calculada, nunca gravada.** "Vencido" depende do dia de hoje, então é calculado na tela. Não há rotina agendada nem campo que fique desatualizado. [`lib/status.ts`](lib/status.ts)

## Tecnologias

Next.js 16, React 19, TypeScript, Firebase (Authentication, Firestore e regras de segurança), Tailwind CSS 4, SheetJS (`xlsx`), `qrcode`. Testes com o executor nativo do Node.

## Como rodar

Precisa de Node 24.12 ou mais novo e Java 25 ou mais novo, usado pelo emulador do Firebase. Não precisa de conta nem de projeto Firebase.

```bash
npm ci
cp .env.example .env.local   # já vem no modo emulador
npm run emulators            # terminal 1
npm run seed                 # terminal 2: dados fictícios
npm run dev                  # terminal 2: http://localhost:3000
```

| Login | Perfil | Senha |
| --- | --- | --- |
| `admin@teste.test` | administrador | `teste-emulador` |
| `tecnico@teste.test` | técnico | `teste-emulador` |

Esses logins só existem no emulador local. O `seed` apaga os dados do emulador e grava tudo de novo, com datas relativas ao dia em que roda.

Em um projeto Firebase real: preencha as variáveis comentadas em [`.env.example`](.env.example), publique [`firestore.rules`](firestore.rules), crie os logins no console e um documento `users/{uid}` com o campo `role` (`admin` ou `tecnico`).

## Testes

```bash
npm test             # 69 testes das funções puras
npm run test:rules   # 96 testes de regras e gravações no emulador (pare o `npm run emulators` antes)
npm run typecheck
npm run lint
```

## Limites conhecidos

- Não há demonstração online: para ver funcionando, rode com o emulador, como acima.
- A importação espera os títulos de coluna definidos em [`lib/planilha.ts`](lib/planilha.ts).
- Exige internet para salvar. Não há modo offline.
- Não guarda fotos.
- Não lê QR Code dentro do app: a pessoa digita o número do extintor.

## Autor

Autor: Daniel Oliveira ([github.com/Danxoliv](https://github.com/Danxoliv))

Todos os direitos reservados. Código disponível apenas para consulta.
