// As partes do plano, em português do Brasil (você). Cofre = vault; dólar digital = USDC.
import type { Catalog } from "../catalog";

const QUEUE = "uma retirada espera até os tomadores pagarem ou entrarem novos depósitos";

export const PARTS_PT_BR = {
  parts: {
    items: {
      keep: {
        title: "Deixar em USDC",
        rate: "0% ao ano",
        whoPays: "Ninguém. Ele continua valendo um dólar.",
        howLose: "Ele não rende, e o USDC pode deixar de acompanhar o dólar.",
        takeOut: "Sim, a qualquer hora.",
      },
      steady: {
        title: "Cofre Steakhouse USDC (Kamino)",
        rate: "cerca de 4,1% ao ano nos últimos 12 meses; muda todo dia",
        whoPays:
          "Quem pega USDC emprestado dando SOL e BTC como garantia paga juros. O gestor do cofre distribui o dinheiro entre pools de empréstimo da Kamino e fica com 5% dos rendimentos.",
        howLose:
          "Um ataque hacker, ou empréstimos que ficam sem pagar se SOL ou BTC caírem rápido demais. Quando quase todo o USDC está emprestado, os saques esperam.",
        takeOut: "Normalmente no mesmo dia. Faz 617 dias que ele não tem fila de saque.",
      },
      higher: {
        title: "Cofre USDC de empréstimos do mundo real (Kamino)",
        rate: "cerca de 6,1% ao ano nos últimos 90 dias; muda todo dia",
        whoPays:
          "Empresas que pegam empréstimos com ativos do mundo real como garantia pagam juros. A RockawayX gere o cofre, e o cofre fica com 5% dos rendimentos.",
        howLose:
          "Esses tomadores, ou os ativos por trás deles, podem falhar fora da blockchain. Cerca de 95% está emprestado, então as retiradas podem esperar numa fila até os empréstimos serem pagos. O cofre tem menos de um ano.",
        takeOut:
          "Nem sempre, e hoje não: quase tudo está emprestado, então uma retirada espera numa fila até os tomadores pagarem ou entrarem novos depósitos.",
      },
      jitosol: {
        title: "JitoSOL (SOL em staking)",
        rate: "cerca de 5% ao ano em SOL; o valor em dólar acompanha o preço do SOL",
        whoPays: "A Solana paga SOL novo a quem faz staking para ajudar a rodar a rede, mais taxas de quem negocia.",
        howLose: "O preço do SOL pode cair muito: caiu cerca de 40% entre setembro e dezembro de 2026.",
        takeOut: "Você pode trocar de volta a qualquer hora pelo preço do dia, que pode ser menor.",
      },
    },
    why: {
      keep: "Dólares à mão: USDC na sua própria conta, sai a qualquer hora. Não rende.",
      steady: "Dólares estáveis: quem pega emprestado paga juros, e normalmente você consegue tirar no mesmo dia.",
      higher: "Rendimento maior: já pagou mais, e uma retirada pode esperar numa fila até os empréstimos serem pagos.",
      jitosol: "Crescimento em SOL: rende em SOL, então o valor em dólar acompanha o preço do SOL, para baixo e para cima.",
    },
    rate: {
      fixedReading: (fixed: string, day: string) => `${fixed}. Uma leitura fixa de ${day}: não deu para ler a taxa ao vivo.`,
      about90: (pct: string) => `Cerca de ${pct} ao ano nos últimos 90 dias.`,
    },
    verdict: {
      fits: "Combina com a sua meta",
      fitsCatch: "Combina, com um porém",
      body: {
        keep: "Ele continua valendo um dólar na sua própria conta. Não rende.",
        steady: "Emprestado a quem pega empréstimo dando SOL e BTC como garantia. Faz 617 dias que não tem fila de saque.",
        higher: "Já pagou mais, com empréstimos que têm ativos do mundo real por trás, e uma retirada pode esperar numa fila.",
        jitosol: "Rende em SOL, então o valor em dólar acompanha o preço do SOL, para baixo e para cima.",
      },
    },
    outcomes: {
      pays: "Quem paga você?",
      lose: "Você pode perder dinheiro?",
      out: "Você pode tirar hoje?",
      nobody: "Ninguém",
      network: "A rede",
      borrowers: "Quem pega emprestado",
      yes: "Sim",
      notAlways: "Nem sempre",
    },
    instant: {
      steadyThen:
        "Em 9 de dez de 2026, cerca de US$ 9,2 mi deste cofre (69%) podiam sair na hora; o que passava disso esperava na fila. Outros poupadores dividem esse dinheiro, então pode ser menos quando você tirar.",
      higherThen: `Em 9 de dez de 2026, cerca de US$ 942 dos US$ 22,6 mi deste cofre podiam sair na hora. Quase nada pode sair na hora, então ${QUEUE}.`,
      jitosol: "Não tem fila: você troca de volta para USDC pelo preço do dia.",
      keep: "É USDC na sua própria conta.",
      yoursAllThen: (amount: string) => `Os seus ${amount}: tudo poderia sair naquele dia.`,
      yoursAtPrice: (amount: string) => `Os seus ${amount}: tudo, por aquele preço.`,
      yoursAnyTime: (amount: string) => `Os seus ${amount}: tudo, a qualquer hora.`,
      scarce: (instant: string, tvl: string) => `Cerca de ${instant} dos ${tvl} deste cofre podem sair na hora agora. Quase nada pode sair na hora, então ${QUEUE}.`,
      higherNow: (instant: string, pct: string, low: string) =>
        `Cerca de ${instant} podem sair na hora agora (${pct}% do cofre). Isso pode cair para quase nada (${low}), e aí ${QUEUE}.`,
      steadyNow: (instant: string, pct: string) =>
        `Cerca de ${instant} podem sair na hora agora (${pct}% do cofre). Outros poupadores dividem esse dinheiro, então pode ser menos quando você tirar.`,
      yoursScarce: (amount: string) => `Os seus ${amount}: poderiam sair agora, mas todos os poupadores dividem esse mesmo valor pequeno.`,
      yoursWait: (amount: string) => `Os seus ${amount}: poderiam sair agora. Conte com a espera.`,
      yoursAll: (amount: string) => `Os seus ${amount}: tudo poderia sair agora.`,
      yoursSome: (amount: string, instant: string) => `Os seus ${amount}: cerca de ${instant} poderiam sair agora; o resto esperaria na fila.`,
      stale: (stamp: string) => `Última leitura boa, ${stamp}`,
    },
    goal: {
      money: { USD: "dólares", EUR: "euros", BRL: "reais" },
      noDate: (money: string) => `A sua meta é em ${money} e ainda não tem data.`,
      away: (money: string, months: number) => `A sua meta é em ${money} e falta${months === 1 ? "" : "m"} ${months} ${months === 1 ? "mês" : "meses"}.`,
      higherWaits: "Uma parte está no cofre de rendimento maior, então conte com a espera dessa parte quando tirar.",
      euro: "O USDC acompanha o dólar, então em euros ele também varia com o câmbio entre euro e dólar.",
    },
    explain: {
      ai: "Escrito pelo Plunko AI a partir do seu plano e do teste no passado",
      rules: "Regra do Plunko",
    },
    wait: {
      before: (month: string) => `A parte de rendimento maior é para um dinheiro de que você não vai precisar antes de ${month}.`,
      soon: "A parte de rendimento maior é para um dinheiro de que você não vai precisar tão cedo.",
      rest: "Uma retirada dela pode esperar numa fila até os empréstimos serem pagos. O Plunko não sabe dizer quanto tempo.",
    },
  },
} satisfies Pick<Catalog, "parts">;
