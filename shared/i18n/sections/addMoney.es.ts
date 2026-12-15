// Part 2b, the "addMoney" section in Latin American neutral Spanish (tú). Written, not
// machine-translated; waiting on a native reviewer. The user's Plunko wallet is "cuenta"; a wallet
// app or exchange is "billetera"; USDC is "dólar digital" with USDC as its name.
import type { Catalog } from "../catalog";

export const addMoneyEs = {
  ways: {
    usdc: { title: "Enviar USDC", body: "Desde cualquier billetera o exchange, en la red Solana.", tag: "Cualquier país" },
  },
  headingPlain: "Agrega dólares a tu propia cuenta",
  heading: (amount: string, goal: string) => `Agrega ${amount} para ${goal}`,
  screen: {
    howToAdd: "Cómo agregar dinero",
    showAddress: "Mostrar la dirección de mi cuenta",
  },
  realUsdc: {
    listed: "listado en CoinGecko",
    notListed: "no listado en CoinGecko",
    cantTell: "no se sabe si está listado en CoinGecko",
    listingCantTell: "no se sabe si está listado",
    rank: (rank: number, total: number) => `, puesto ${rank} de ${total} por nombre`,
    noOthers: "ningún otro token usa el nombre USDC en Solana",
    oneOther: "1 token más usa el nombre USDC en Solana",
    others: (count: number) => `${count} tokens más usan el nombre USDC en Solana`,
    line: (listed: string, rank: string, others: string) => `USDC verdadero: ${listed}${rank}; ${others}.`,
    mint: (short: string) => `El USDC verdadero es ${short}. Revisa que tu billetera muestre la misma dirección.`,
    rankNote: "El puesto es el orden en nuestro conjunto de datos: primero los listados en CoinGecko, luego el pool más grande. No es el ranking de mercado de CoinGecko.",
    seeCopies: "Ver las copias",
    dataset: (name: string, date: string) => `Conjunto de datos Gecko ${name}, leído el ${date}`,
  },
} satisfies Catalog["addMoney"];
