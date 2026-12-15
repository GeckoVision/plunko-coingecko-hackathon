// Part 2b, the "addMoney" section in Brazilian Portuguese (você). Written, not machine-translated;
// waiting on a native reviewer. The user's Plunko wallet is "conta"; a wallet app or exchange is
// "carteira"; USDC is "dólar digital" with USDC as its name.
import type { Catalog } from "../catalog";

export const addMoneyPt = {
  ways: {
    usdc: { title: "Enviar USDC", body: "De qualquer carteira ou corretora, na rede Solana.", tag: "Qualquer país" },
  },
  headingPlain: "Adicione dólares à sua própria conta",
  heading: (amount: string, goal: string) => `Adicione ${amount} para ${goal}`,
  screen: {
    howToAdd: "Como adicionar dinheiro",
    showAddress: "Mostrar o endereço da minha conta",
  },
  realUsdc: {
    listed: "listado na CoinGecko",
    notListed: "não listado na CoinGecko",
    cantTell: "não dá para saber se está listado na CoinGecko",
    listingCantTell: "não dá para saber se está listado",
    rank: (rank: number, total: number) => `, posição ${rank} de ${total} pelo nome`,
    noOthers: "nenhum outro token usa o nome USDC na Solana",
    oneOther: "1 outro token usa o nome USDC na Solana",
    others: (count: number) => `${count} outros tokens usam o nome USDC na Solana`,
    line: (listed: string, rank: string, others: string) => `USDC verdadeiro: ${listed}${rank}; ${others}.`,
    mint: (short: string) => `O USDC verdadeiro é ${short}. Confira se a sua carteira mostra o mesmo endereço.`,
    rankNote: "A posição é a ordem no nosso conjunto de dados: primeiro os listados na CoinGecko, depois o maior pool. Não é o ranking de mercado da CoinGecko.",
    seeCopies: "Ver as cópias",
    dataset: (name: string, date: string) => `Conjunto de dados Gecko ${name}, lido em ${date}`,
  },
} satisfies Catalog["addMoney"];
