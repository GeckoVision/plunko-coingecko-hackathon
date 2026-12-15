import { ScrollView } from "react-native";

import { AddMoneyFlow } from "@/components/kobby/add-money-flow";
import { BackButton } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";

/** Add money (Figma 4a, 11 Dec 2026): send USDC on Solana to the saver's own wallet. */
export default function AddScreen() {
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <BackButton fallback="/" />
        <AddMoneyFlow />
      </ScrollView>
    </ScreenContainer>
  );
}
