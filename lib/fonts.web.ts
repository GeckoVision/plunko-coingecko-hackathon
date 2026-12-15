// Web: the same TASA Orbiter Display/Text WOFF2 files the Gecko landing self-hosts
// (assets/fonts/tasa, OFL.txt alongside), plus Geist Mono from Google Fonts (OFL).
import { GeistMono_400Regular } from "@expo-google-fonts/geist-mono/400Regular";
import { GeistMono_500Medium } from "@expo-google-fonts/geist-mono/500Medium";

import { FONT } from "./font-names";

export const FONT_SOURCES = {
  [FONT.text]: require("@/assets/fonts/tasa/TASAOrbiterText-Regular.woff2"),
  [FONT.textMedium]: require("@/assets/fonts/tasa/TASAOrbiterText-Medium.woff2"),
  [FONT.textSemibold]: require("@/assets/fonts/tasa/TASAOrbiterText-SemiBold.woff2"),
  [FONT.textBold]: require("@/assets/fonts/tasa/TASAOrbiterText-Bold.woff2"),
  [FONT.display]: require("@/assets/fonts/tasa/TASAOrbiterDisplay-SemiBold.woff2"),
  [FONT.displayBold]: require("@/assets/fonts/tasa/TASAOrbiterDisplay-Bold.woff2"),
  [FONT.mono]: GeistMono_400Regular,
  [FONT.monoMedium]: GeistMono_500Medium,
};
