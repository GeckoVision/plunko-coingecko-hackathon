// The "account" and "planCard" sections in Latin American neutral Spanish (tú). The user's Plunko
// wallet is "cuenta"; a wallet app is "billetera". Written, not machine-translated;
// waiting on a native reviewer.
import type { Catalog } from "../catalog";

export const ACCOUNT_ES = {
  account: {
    signedInWith: (way: string, short: string) => `Iniciaste sesión con ${way} · cuenta ${short}`,
    way: { google: "Google", email: "correo", apple: "Apple" },
    sameWay: "Inicia sesión siempre de la misma forma en todos tus dispositivos. Google y el correo abren cuentas distintas, salvo que las vincules.",
    linkedTitle: "Formas de entrar a esta cuenta",
    linkedLine: (ways: string) => `Abren esta cuenta: ${ways}`,
    addTitle: "Agregar otra forma de iniciar sesión",
    addGoogle: "Agregar Google",
    addEmail: "Agregar un correo",
    emailLabel: "Correo",
    emailPlaceholder: "tu@ejemplo.com",
    sendCode: "Envíame un código",
    codeLabel: "Código del correo",
    codePlaceholder: "Código de 6 dígitos",
    confirm: "Agregar este correo",
    cancel: "Cancelar",
    waitingGoogle: "Esperando la página de Google…",
    linked: {
      google: "Ahora Google también abre esta cuenta.",
      email: "Ahora ese correo también abre esta cuenta.",
    },
    taken: {
      google: "Esa cuenta de Google ya abre otra cuenta de Plunko. Inicia sesión con ella para ver esa cuenta.",
      email: "Ese correo ya abre otra cuenta de Plunko. Inicia sesión con él para ver esa cuenta.",
    },
    cancelled: "No cambió nada.",
    failed: "No terminó, así que no cambió nada. Intenta de nuevo.",
    lastTime: (way: string) => `La última vez: ${way}`,
    lastWay: { google: "Google", email: "correo", apple: "Apple", wallet: "tu billetera" },
  },
  planCard: {
    readingRate: "Leyendo la tasa de Kamino…",
    rateUnread: "No se pudo leer la tasa ahora.",
    atThatRate: (line: string) => `A esa tasa: ${line}`,
    pastRates: "Tasas pasadas, no una promesa",
    steady: {
      whoPays:
        "Quienes piden USDC prestado dejando SOL y BTC como respaldo pagan intereses. El gestor de la bóveda lo reparte entre pools de préstamo de Kamino y se queda con el 5% de las ganancias.",
      howLose:
        "Un hackeo, o préstamos que quedan sin pagar si SOL o BTC caen demasiado rápido. Cuando casi todo el USDC está prestado, los retiros esperan.",
      takeOut: "Normalmente el mismo día. Lleva 617 días sin fila de retiro.",
    },
    partTitle: {
      keep: "Mantenerlo en USDC",
      steady: "Bóveda Steakhouse USDC (Kamino)",
      higher: "Bóveda USDC de préstamos del mundo real (Kamino)",
      jitosol: "JitoSOL (SOL en staking)",
    },
    signStop: "Plunko detiene todo lo que no coincide con lo que pediste, y no se envía nada.",
    dreamReach: (amount: string, phrase: string, by: string) => `${amount} al mes: ${phrase} para ${by}.`,
  },
} satisfies Pick<Catalog, "account" | "planCard">;
