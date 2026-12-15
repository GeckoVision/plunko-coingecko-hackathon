// El plan guardado que sigue a la cuenta (components/kobby/profile-sync.tsx), en español.
import type { Catalog } from "../catalog";

export const PROFILE_SYNC_ES = {
  profileSync: {
    ask: "Firma una vez para que Plunko guarde tu plan en todos tus dispositivos. No se mueve nada.",
    sign: "Firmar una vez",
    later: "Ahora no",
    on: "Tu plan queda guardado en tu cuenta y te sigue en otros dispositivos.",
    failed: "Plunko no pudo abrir tu plan guardado. Sigue en este dispositivo. Inténtalo más tarde.",
  },
} satisfies Pick<Catalog, "profileSync">;
