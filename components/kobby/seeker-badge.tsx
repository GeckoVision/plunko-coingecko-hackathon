import { Ionicons } from "@expo/vector-icons";
import { Text, View } from "react-native";

import { K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { trpc } from "@/lib/trpc";
import { useWallet } from "@/lib/wallet/wallet-provider";

/**
 * "Seeker saver": the connected wallet holds a Seeker Genesis Token (read by Plunko's server from
 * Solana, server/services/seeker-genesis.ts). Recognition only: no fee change and no money perk.
 * Shows nothing while reading, when the wallet holds none, and when the read fails.
 */
export function SeekerSaverBadge() {
  const t = useT();
  const B = t.copy.seekerBadge;
  const wallet = useWallet();
  const owner = wallet.address;
  const status = trpc.kobby.seekerSaver.useQuery({ wallet: owner ?? "" }, { enabled: Boolean(owner), staleTime: 10 * 60_000, retry: 0 });
  if (!owner || status.data?.held !== true) return null;
  return (
    <View
      accessible
      accessibilityLabel={B.a11y}
      className="flex-row items-center gap-3 rounded-xl border p-3"
      style={{ borderColor: K.accentLine, backgroundColor: K.surface }}
    >
      <Ionicons name="phone-portrait-outline" size={26} color={K.accentText} />
      <View className="flex-1">
        <Text className="font-sans text-[14px] font-semibold leading-5 text-foreground">{B.title}</Text>
        <Text className="font-sans text-[12px] leading-4 text-muted">{B.line}</Text>
      </View>
    </View>
  );
}
