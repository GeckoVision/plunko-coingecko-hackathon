// Las partes del plan, en español neutro latinoamericano (tú). Bóveda = vault; dólar digital = USDC.
import type { Catalog } from "../catalog";

const QUEUE = "un retiro espera hasta que los prestatarios paguen o lleguen nuevos depósitos";

export const PARTS_ES = {
  parts: {
    items: {
      keep: {
        title: "Mantenerlo en USDC",
        rate: "0% al año",
        whoPays: "Nadie. Sigue valiendo un dólar.",
        howLose: "No crece, y el USDC podría dejar de seguir al dólar.",
        takeOut: "Sí, en cualquier momento.",
      },
      steady: {
        title: "Bóveda Steakhouse USDC (Kamino)",
        rate: "unos 4,1% al año en los últimos 12 meses; cambia cada día",
        whoPays:
          "Quienes piden USDC prestado dejando SOL y BTC como respaldo pagan intereses. El gestor de la bóveda lo reparte entre pools de préstamo de Kamino y se queda con el 5% de las ganancias.",
        howLose:
          "Un hackeo, o préstamos que quedan sin pagar si SOL o BTC caen demasiado rápido. Cuando casi todo el USDC está prestado, los retiros esperan.",
        takeOut: "Normalmente el mismo día. Lleva 617 días sin fila de retiro.",
      },
      higher: {
        title: "Bóveda USDC de préstamos del mundo real (Kamino)",
        rate: "unos 6,1% al año en los últimos 90 días; cambia cada día",
        whoPays:
          "Empresas que piden préstamos con activos del mundo real como respaldo pagan intereses. RockawayX gestiona la bóveda, y la bóveda se queda con el 5% de las ganancias.",
        howLose:
          "Esos prestatarios, o los activos detrás de ellos, pueden fallar fuera de la blockchain. Cerca del 95% está prestado, así que los retiros pueden esperar en una fila hasta que se paguen los préstamos. La bóveda tiene menos de un año.",
        takeOut:
          "No siempre, y hoy no: casi todo está prestado, así que un retiro espera en una fila hasta que los prestatarios paguen o lleguen nuevos depósitos.",
      },
      jitosol: {
        title: "JitoSOL (SOL en staking)",
        rate: "unos 5% al año en SOL; su valor en dólares sigue el precio de SOL",
        whoPays: "Solana paga SOL nuevo a quienes hacen staking para ayudar a operar la red, más comisiones de quienes operan.",
        howLose: "El precio de SOL puede caer mucho: cayó cerca de 40% entre septiembre y diciembre de 2026.",
        takeOut: "Puedes cambiarlo de vuelta en cualquier momento al precio del día, que puede ser menor.",
      },
    },
    why: {
      keep: "Dólares a mano: USDC en tu propia cuenta, sale en cualquier momento. No crece.",
      steady: "Dólares estables: quienes piden prestado pagan intereses, y normalmente puedes retirarlo el mismo día.",
      higher: "Mayor rendimiento: ha pagado más, y un retiro puede esperar en una fila hasta que se paguen los préstamos.",
      jitosol: "Crecimiento en SOL: gana en SOL, así que su valor en dólares sigue el precio de SOL, hacia abajo y hacia arriba.",
    },
    rate: {
      fixedReading: (fixed: string, day: string) => `${fixed}. Una lectura fija del ${day}: no se pudo leer la tasa en vivo.`,
      about90: (pct: string) => `Unos ${pct} al año en los últimos 90 días.`,
    },
    verdict: {
      fits: "Encaja con tu meta",
      fitsCatch: "Encaja, con una condición",
      body: {
        keep: "Sigue valiendo un dólar en tu propia cuenta. No crece.",
        steady: "Prestado a quienes piden préstamos dejando SOL y BTC como respaldo. Lleva 617 días sin fila de retiro.",
        higher: "Ha pagado más, con préstamos respaldados por activos del mundo real, y un retiro puede esperar en una fila.",
        jitosol: "Gana en SOL, así que su valor en dólares sigue el precio de SOL, hacia abajo y hacia arriba.",
      },
    },
    outcomes: {
      pays: "¿Quién te paga?",
      lose: "¿Puedes perder dinero?",
      out: "¿Puedes retirarlo hoy?",
      nobody: "Nadie",
      network: "La red",
      borrowers: "Quienes piden prestado",
      yes: "Sí",
      notAlways: "No siempre",
    },
    instant: {
      steadyThen:
        "El 9 de dic de 2026, unos US$ 9,2 M de esta bóveda (69%) podían salir al momento; lo que pasaba de eso esperaba en la fila. Otros ahorristas comparten ese dinero, así que puede ser menos cuando retires.",
      higherThen: `El 9 de dic de 2026, unos US$ 942 de los US$ 22,6 M de esta bóveda podían salir al momento. Casi nada puede salir al momento, así que ${QUEUE}.`,
      jitosol: "No hay fila: lo cambias de vuelta a USDC al precio del día.",
      keep: "Es USDC en tu propia cuenta.",
      yoursAllThen: (amount: string) => `Tus ${amount}: todo podía salir ese día.`,
      yoursAtPrice: (amount: string) => `Tus ${amount}: todo, a ese precio.`,
      yoursAnyTime: (amount: string) => `Tus ${amount}: todo, en cualquier momento.`,
      scarce: (instant: string, tvl: string) => `Unos ${instant} de los ${tvl} de esta bóveda pueden salir al momento ahora. Casi nada puede salir al momento, así que ${QUEUE}.`,
      higherNow: (instant: string, pct: string, low: string) =>
        `Unos ${instant} pueden salir al momento ahora (${pct}% de la bóveda). Eso puede bajar a casi nada (${low}), y entonces ${QUEUE}.`,
      steadyNow: (instant: string, pct: string) =>
        `Unos ${instant} pueden salir al momento ahora (${pct}% de la bóveda). Otros ahorristas comparten ese dinero, así que puede ser menos cuando retires.`,
      yoursScarce: (amount: string) => `Tus ${amount}: podrían salir ahora, pero todos los ahorristas comparten ese mismo monto pequeño.`,
      yoursWait: (amount: string) => `Tus ${amount}: podrían salir ahora. Cuenta con que espere.`,
      yoursAll: (amount: string) => `Tus ${amount}: todo podría salir ahora.`,
      yoursSome: (amount: string, instant: string) => `Tus ${amount}: unos ${instant} podrían salir ahora; el resto esperaría en la fila.`,
      stale: (stamp: string) => `Última lectura buena, ${stamp}`,
    },
    goal: {
      money: { USD: "dólares", EUR: "euros", BRL: "reales" },
      noDate: (money: string) => `Tu meta es en ${money} y todavía no tiene fecha.`,
      away: (money: string, months: number) => `Tu meta es en ${money} y ${months === 1 ? "falta" : "faltan"} ${months} ${months === 1 ? "mes" : "meses"}.`,
      higherWaits: "Una parte está en la bóveda de mayor rendimiento, así que cuenta con que esa parte espere cuando retires.",
      euro: "El USDC sigue al dólar, así que en euros también se mueve con el tipo de cambio entre euro y dólar.",
    },
    explain: {
      ai: "Escrito por Plunko AI a partir de tu plan y su prueba con el pasado",
      rules: "Regla de Plunko",
    },
    wait: {
      before: (month: string) => `La parte de mayor rendimiento es para dinero que no vas a necesitar antes de ${month}.`,
      soon: "La parte de mayor rendimiento es para dinero que no vas a necesitar pronto.",
      rest: "Un retiro de ella puede esperar en una fila hasta que se paguen los préstamos. Plunko no puede decirte cuánto tiempo.",
    },
  },
} satisfies Pick<Catalog, "parts">;
