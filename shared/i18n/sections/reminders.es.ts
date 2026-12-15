// Recordatorios locales (expo-notifications, programados solo en el teléfono) y la insignia Seeker,
// en español. Glosario: la cuenta Plunko del usuario es "cuenta"; una app de billetera es "billetera".
import type { Catalog } from "../catalog";

export const REMINDERS_ES = {
  reminders: {
    promptTitle: "¿Quieres un recordatorio?",
    promptBody: (day: string) => `Plunko puede recordarte cada mes el día ${day} que hagas el depósito del mes, avisarte cuando llegues al 25%, 50%, 75% y 100% de tu meta, y avisarte cuando el precio del dólar se mueva.`,
    local: "Los recordatorios se programan en este teléfono. Para las noticias de precio, el teléfono lee precios públicos; no se envía nada sobre ti.",
    yes: "Sí, recuérdame",
    later: "Ahora no",
    on: "Los recordatorios están activos. Puedes apagarlos en la pestaña Perfil.",
    denied: "Las notificaciones de Plunko están apagadas en los ajustes del teléfono. Actívalas ahí para recibir recordatorios.",
    settingsTitle: "Recordatorios",
    toggle: "Recordatorios y noticias de precio",
    settingsLine: (day: string) => `Cada mes el día ${day}, cuando llegues al 25%, 50%, 75% y 100%, y cuando el precio del dólar se mueva.`,
    channel: "Recordatorios",
    monthlyTitle: "Hora del depósito de este mes",
    monthlyBody: (goal: string) => `Un paso más hacia ${goal}. Abre Plunko cuando quieras.`,
    milestoneTitle: (pct: string) => `Llegaste al ${pct} de tu meta`,
    milestoneBody: (goal: string) => `${goal} está más cerca. Sigue así.`,
    doneTitle: "Llegaste a tu meta",
    doneBody: (goal: string) => `Guardaste lo que planeaste para ${goal}.`,
    priceUpTitle: (pct: string) => `El dólar subió ${pct} esta semana`,
    priceDownTitle: (pct: string) => `El dólar bajó ${pct} esta semana`,
    priceBody: (now: string, before: string) => `1 dólar digital vale ${now} ahora. Valía ${before} hace una semana. Precio de CoinGecko.`,
    pegTitle: "USDC está fuera de su precio",
    pegBody: (price: string) => `1 USDC vale ${price} ahora, no $1,00. Precio de CoinGecko. Abre Plunko para ver qué significa.`,
  },
  seekerBadge: {
    title: "Ahorrador Seeker",
    line: "Tu billetera tiene el Seeker Genesis Token.",
    a11y: "Insignia: Ahorrador Seeker. Tu billetera tiene el Seeker Genesis Token.",
  },
} satisfies Pick<Catalog, "reminders" | "seekerBadge">;
