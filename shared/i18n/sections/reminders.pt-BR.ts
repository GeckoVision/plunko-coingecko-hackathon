// Lembretes locais (expo-notifications, agendados só no aparelho) e o selo Seeker, em português do
// Brasil. Glossário: a conta Plunko do usuário é "conta"; um app de carteira é "carteira".
import type { Catalog } from "../catalog";

export const REMINDERS_PT = {
  reminders: {
    promptTitle: "Quer um lembrete?",
    promptBody: (day: string) => `O Plunko pode lembrar você todo mês no dia ${day} de fazer o depósito do mês, avisar quando você chegar a 25%, 50%, 75% e 100% da sua meta, e avisar quando o preço do dólar mexer.`,
    local: "Os lembretes são marcados neste aparelho. Para as notícias de preço, o aparelho lê preços públicos; nada sobre você é enviado.",
    yes: "Sim, me lembre",
    later: "Agora não",
    on: "Os lembretes estão ligados. Você pode desligar na aba Perfil.",
    denied: "As notificações do Plunko estão desligadas nos ajustes do aparelho. Ligue lá para receber lembretes.",
    settingsTitle: "Lembretes",
    toggle: "Lembretes e notícias de preço",
    settingsLine: (day: string) => `Todo mês no dia ${day}, quando você chegar a 25%, 50%, 75% e 100%, e quando o preço do dólar mexer.`,
    channel: "Lembretes",
    monthlyTitle: "Hora do depósito deste mês",
    monthlyBody: (goal: string) => `Mais um passo para ${goal}. Abra o Plunko quando quiser.`,
    milestoneTitle: (pct: string) => `Você chegou a ${pct} da sua meta`,
    milestoneBody: (goal: string) => `${goal} está mais perto. Continue assim.`,
    doneTitle: "Você chegou à sua meta",
    doneBody: (goal: string) => `Você guardou o que planejou para ${goal}.`,
    priceUpTitle: (pct: string) => `O dólar subiu ${pct} nesta semana`,
    priceDownTitle: (pct: string) => `O dólar caiu ${pct} nesta semana`,
    priceBody: (now: string, before: string) => `1 dólar digital vale ${now} agora. Valia ${before} há uma semana. Preço da CoinGecko.`,
    pegTitle: "O USDC está fora do seu preço",
    pegBody: (price: string) => `1 USDC vale ${price} agora, não $1,00. Preço da CoinGecko. Abra o Plunko para ver o que isso significa.`,
  },
  seekerBadge: {
    title: "Poupador Seeker",
    line: "Sua carteira tem o Seeker Genesis Token.",
    a11y: "Selo: Poupador Seeker. Sua carteira tem o Seeker Genesis Token.",
  },
} satisfies Pick<Catalog, "reminders" | "seekerBadge">;
