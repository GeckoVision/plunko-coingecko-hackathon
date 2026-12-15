// Native (Android/iOS): TASA Orbiter as TTF from Google Fonts (OFL), plus Geist Mono (OFL).
// Google ships one TASA Orbiter family, so on native the Display and Text roles share it.
// The web build loads the landing's own Display/Text WOFF2 files instead (fonts.web.ts).
import { GeistMono_400Regular } from "@expo-google-fonts/geist-mono/400Regular";
import { GeistMono_500Medium } from "@expo-google-fonts/geist-mono/500Medium";
// Deep imports: the package index pulls in every weight.
import { TASAOrbiter_400Regular } from "@expo-google-fonts/tasa-orbiter/400Regular";
import { TASAOrbiter_500Medium } from "@expo-google-fonts/tasa-orbiter/500Medium";
import { TASAOrbiter_600SemiBold } from "@expo-google-fonts/tasa-orbiter/600SemiBold";
import { TASAOrbiter_700Bold } from "@expo-google-fonts/tasa-orbiter/700Bold";

import { FONT } from "./font-names";

export const FONT_SOURCES = {
  [FONT.text]: TASAOrbiter_400Regular,
  [FONT.textMedium]: TASAOrbiter_500Medium,
  [FONT.textSemibold]: TASAOrbiter_600SemiBold,
  [FONT.textBold]: TASAOrbiter_700Bold,
  [FONT.display]: TASAOrbiter_600SemiBold,
  [FONT.displayBold]: TASAOrbiter_700Bold,
  [FONT.mono]: GeistMono_400Regular,
  [FONT.monoMedium]: GeistMono_500Medium,
};
