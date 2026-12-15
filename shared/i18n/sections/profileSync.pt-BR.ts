// O plano salvo que acompanha a conta (components/kobby/profile-sync.tsx), em português do Brasil.
// Glossário: a conta Plunko do usuário é "conta"; um app de carteira é "carteira".
import type { Catalog } from "../catalog";

export const PROFILE_SYNC_PT = {
  profileSync: {
    ask: "Assine uma vez para o Plunko guardar o seu plano em todos os seus aparelhos. Nada é movido.",
    sign: "Assinar uma vez",
    later: "Agora não",
    on: "O seu plano fica salvo na sua conta e acompanha você em outros aparelhos.",
    failed: "O Plunko não conseguiu abrir o seu plano salvo. Ele continua neste aparelho. Tente de novo mais tarde.",
  },
} satisfies Pick<Catalog, "profileSync">;
