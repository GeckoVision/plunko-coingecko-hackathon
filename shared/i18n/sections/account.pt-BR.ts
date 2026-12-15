// The "account" and "planCard" sections in Brazilian Portuguese (você). The user's Plunko wallet is
// "conta"; a wallet app is "carteira". Written, not machine-translated; waiting on a native reviewer.
import type { Catalog } from "../catalog";

export const ACCOUNT_PT_BR = {
  account: {
    signedInWith: (way: string, short: string) => `Você entrou com ${way} · conta ${short}`,
    way: { google: "Google", email: "e-mail", apple: "Apple" },
    sameWay: "Entre sempre do mesmo jeito em todos os aparelhos. Google e e-mail abrem contas diferentes, a menos que você ligue os dois.",
    linkedTitle: "Formas de entrar nesta conta",
    linkedLine: (ways: string) => `Abrem esta conta: ${ways}`,
    addTitle: "Adicionar outra forma de entrar",
    addGoogle: "Adicionar Google",
    addEmail: "Adicionar um e-mail",
    emailLabel: "E-mail",
    emailPlaceholder: "voce@exemplo.com",
    sendCode: "Me mande um código",
    codeLabel: "Código do e-mail",
    codePlaceholder: "Código de 6 dígitos",
    confirm: "Adicionar este e-mail",
    cancel: "Cancelar",
    waitingGoogle: "Esperando a página do Google…",
    linked: {
      google: "Agora o Google também abre esta conta.",
      email: "Agora esse e-mail também abre esta conta.",
    },
    taken: {
      google: "Essa conta Google já abre outra conta Plunko. Entre com ela para ver essa conta.",
      email: "Esse e-mail já abre outra conta Plunko. Entre com ele para ver essa conta.",
    },
    cancelled: "Nada mudou.",
    failed: "Isso não terminou, então nada mudou. Tente de novo.",
    lastTime: (way: string) => `Da última vez: ${way}`,
    lastWay: { google: "Google", email: "e-mail", apple: "Apple", wallet: "a sua carteira" },
  },
  planCard: {
    readingRate: "Lendo a taxa da Kamino…",
    rateUnread: "Não deu para ler a taxa agora.",
    atThatRate: (line: string) => `Nessa taxa: ${line}`,
    pastRates: "Taxas passadas, não uma promessa",
    steady: {
      whoPays:
        "Quem pega USDC emprestado dando SOL e BTC como garantia paga juros. O gestor do cofre distribui o dinheiro entre pools de empréstimo da Kamino e fica com 5% dos rendimentos.",
      howLose:
        "Um ataque hacker, ou empréstimos que ficam sem pagar se SOL ou BTC caírem rápido demais. Quando quase todo o USDC está emprestado, os saques esperam.",
      takeOut: "Normalmente no mesmo dia. Faz 617 dias que ele não tem fila de saque.",
    },
    partTitle: {
      keep: "Deixar em USDC",
      steady: "Cofre Steakhouse USDC (Kamino)",
      higher: "Cofre USDC de empréstimos do mundo real (Kamino)",
      jitosol: "JitoSOL (SOL em staking)",
    },
    signStop: "O Plunko para tudo o que não bate com o que você pediu, e nada é enviado.",
    dreamReach: (amount: string, phrase: string, by: string) => `${amount} por mês: ${phrase} até ${by}.`,
  },
} satisfies Pick<Catalog, "account" | "planCard">;
